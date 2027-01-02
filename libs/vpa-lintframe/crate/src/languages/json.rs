use jsonc_parser::ast::{ObjectPropName, Value};
use jsonc_parser::common::Ranged;
use jsonc_parser::{CollectOptions, ParseOptions, parse_to_ast};

use crate::languages::data::{Document, Kind, Style, SyntaxError, unlike_source};
use crate::tree::{self, Builder, Language, Shape, Shaped as _, Source};

const BYTES_PER_NODE: usize = 12;

const OPTIONS: ParseOptions = ParseOptions {
    allow_comments: true,
    allow_trailing_commas: true,
    allow_loose_object_property_names: false,
    allow_missing_commas: false,
    allow_single_quoted_strings: false,
    allow_hexadecimal_numbers: false,
    allow_unary_plus_numbers: false,
    allow_bare_decimal_point_numbers: false,
    allow_non_finite_numbers: false,
    allow_extended_string_escapes: false,
};

struct Reading<'text> {
    text: &'text str,
    made: Builder<Kind>,
}

impl Reading<'_> {
    fn scalar(&mut self, at: &impl Ranged, style: Style, value: &str) {
        let range = at.start()..at.end();
        let parsed = unlike_source(self.text, range.clone(), style, value);
        self.made.leaf(Kind::Scalar { style }, range, parsed);
    }

    fn value(&mut self, value: &Value<'_>) {
        let range = value.start()..value.end();
        match value {
            Value::StringLit(string) => self.scalar(string, Style::DoubleQuoted, &string.value),
            Value::NumberLit(number) => self.scalar(number, Style::Plain, number.value),
            Value::BooleanLit(_) | Value::NullKeyword(_) => {
                let style = Style::Plain;
                self.made.leaf(Kind::Scalar { style }, range, None);
            }
            Value::Array(array) => {
                self.made.open(Kind::Sequence, range);
                for element in &array.elements {
                    self.value(element);
                }
                self.made.close();
            }
            Value::Object(object) => {
                self.made.open(Kind::Mapping, range);
                for property in &object.properties {
                    self.made.open(Kind::Pair, property.start()..property.end());
                    match &property.name {
                        ObjectPropName::String(name) => {
                            self.scalar(name, Style::DoubleQuoted, &name.value);
                        }
                        ObjectPropName::Word(name) => self.scalar(name, Style::Plain, name.value),
                    }
                    self.value(&property.value);
                    self.made.close();
                }
                self.made.close();
            }
        }
    }
}

pub fn read(raw: &str) -> Result<Document, SyntaxError> {
    let source = Source::new(raw);
    let text = source.text.as_str();
    let parsed =
        parse_to_ast(text, &CollectOptions::default(), &OPTIONS).map_err(|error| SyntaxError {
            at: error.range().start,
            message: error.kind().to_string(),
        })?;
    let value = parsed.value.ok_or_else(|| SyntaxError {
        at: 0,
        message: "The file holds no value".to_owned(),
    })?;
    let mut reading = Reading {
        text,
        made: Builder::new(
            Kind::Document,
            0..text.len(),
            text.len() / BYTES_PER_NODE + 1,
        ),
    };
    reading.value(&value);
    drop(value);
    let tree = reading.made.finish();
    Ok(Document(tree::Document { source, tree }))
}

pub struct Json;

impl Language for Json {
    const NAME: &'static str = "json";
    const EXTENSIONS: &'static [&'static str] = &["json", "jsonc"];
    type Document = Document;

    fn kinds() -> Vec<Shape> {
        Kind::shapes()
    }

    fn read(raw: &str) -> Result<Document, SyntaxError> {
        read(raw)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Map, Value};

    use super::read;
    use crate::languages::data::{Document, Kind, Style};

    fn shown(document: &Document, id: u32) -> Value {
        match document.tree.node(id).kind {
            Kind::Mapping => Value::Object(
                document
                    .pairs(id)
                    .map(|(key, value)| {
                        let name = document.value(key).expect("a name").to_owned();
                        (name, shown(document, value))
                    })
                    .collect::<Map<_, _>>(),
            ),
            Kind::Sequence => document
                .tree
                .children(id)
                .map(|(element, _)| shown(document, element))
                .collect(),
            Kind::Scalar {
                style: Style::Plain,
            } => serde_json::from_str(document.value(id).expect("a scalar")).expect("a value"),
            _ => document.value(id).expect("a string").into(),
        }
    }

    #[test]
    fn a_tree_holds_the_values_of_its_text() {
        for text in [
            r#"{"a":{"b":[1,-2.5e3,true,null,"x"]},"":[],"é":{}}"#,
            r#""a\"b\u00e9\n""#,
            "[\r\n  \"a\",\r\n  []\r\n]\r\n",
            "0",
        ] {
            let document = read(text).expect("the text is JSON");
            let expected: Value = serde_json::from_str(text).expect("the text is JSON");
            assert_eq!(shown(&document, 1), expected, "{text}");
        }
    }

    #[test]
    fn a_pair_covers_its_name_and_its_value() {
        let text = "{ // note\n  \"a\": \"b\", }";
        let document = read(text).expect("a file with comments");
        let pair = document.tree.node(2);
        assert_eq!(&text[pair.start..pair.end], "\"a\": \"b\"");
        let value = document.field(1, "a").expect("the pair");
        assert_eq!(document.value(value), Some("b"));
        assert_eq!(document.field(1, "b"), None);
    }

    #[test]
    fn a_broken_text_is_refused_at_its_place() {
        for (text, at) in [
            ("{\"a\" 1}", 5),
            ("{\"a\": 1 \"b\": 2}", 7),
            ("", 0),
            ("// only", 0),
            ("{'a': 1}", 1),
            ("{\"a\": +1}", 6),
        ] {
            assert_eq!(
                read(text).map_err(|error| error.at).err(),
                Some(at),
                "{text}"
            );
        }
        assert!(read(&"[".repeat(100_000)).is_err());
    }
}
