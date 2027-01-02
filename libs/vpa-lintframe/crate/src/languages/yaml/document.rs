use std::ops::Range;

use bumpalo::Bump;
use rustc_hash::FxHashMap;

use super::depth::{MAX_DEPTH, TOO_DEEP};
use super::parser::{Event, Parser, Properties};
use super::scanner::ScanError;
use crate::languages::data::{Document, Kind, Style, SyntaxError, unlike_source};
use crate::tree::{self, Builder, Language, NodeId, Shape, Shaped as _, Source, Tree};

const BYTES_PER_NODE: usize = 12;

enum Open {
    Sequence,
    Key,
    Value,
}

struct Reading<'t> {
    text: &'t str,
    made: Builder<Kind>,
    open: Vec<Open>,
    anchors: FxHashMap<&'t str, u32>,
}

impl From<ScanError> for SyntaxError {
    fn from(ScanError { at, info }: ScanError) -> Self {
        Self {
            at: at.byte,
            message: info.to_owned(),
        }
    }
}

impl<'t> Reading<'t> {
    fn begin(&mut self, start: usize) {
        if matches!(self.open.last(), Some(Open::Key)) {
            self.made.open(Kind::Pair, start..start);
        }
    }

    fn end(&mut self, end: usize) {
        match self.open.last_mut() {
            Some(place @ Open::Key) => *place = Open::Value,
            Some(place @ Open::Value) => {
                *place = Open::Key;
                self.made.close_at(end);
            }
            _ => {}
        }
    }

    fn leaf(&mut self, kind: Kind, range: Range<usize>, parsed: Option<String>) -> u32 {
        self.begin(range.start);
        let end = range.end;
        let id = self.made.leaf(kind, range, parsed);
        self.end(end);
        id
    }

    fn open(&mut self, kind: Kind, node: Properties<'t>, place: Open) -> Result<(), SyntaxError> {
        let start = node.at.byte;
        if self.open.len() == MAX_DEPTH {
            return Err(SyntaxError {
                at: start,
                message: TOO_DEEP.to_owned(),
            });
        }
        self.begin(start);
        let id = self.made.open(kind, start..start);
        self.anchors.extend(node.anchor.map(|name| (name, id)));
        self.open.push(place);
        Ok(())
    }

    fn add(&mut self, event: Event<'t>, end: usize) -> Result<(), SyntaxError> {
        match event {
            Event::Alias { at, name } => {
                let target = self
                    .anchors
                    .get(name)
                    .map(|id| NodeId(*id))
                    .ok_or_else(|| SyntaxError {
                        at: at.byte,
                        message: format!("no anchor is named {name}"),
                    })?;
                let name = name.to_owned();
                self.leaf(Kind::Alias { name, target }, at.byte..end, None);
            }
            Event::Missing { .. } => {
                let place = end.max(self.made.start());
                self.leaf(Kind::Missing, place..place, None);
            }
            Event::Scalar { node, style, text } => {
                let start = node.at.byte;
                let range = start..end.max(start);
                let (kind, parsed) = if text.is_empty() && style == Style::Plain {
                    (Kind::Missing, None)
                } else {
                    let parsed = unlike_source(self.text, range.clone(), style, text);
                    (Kind::Scalar { style }, parsed)
                };
                let id = self.leaf(kind, range, parsed);
                self.anchors.extend(node.anchor.map(|name| (name, id)));
            }
            Event::SequenceStart(node) => self.open(Kind::Sequence, node, Open::Sequence)?,
            Event::MappingStart(node) => self.open(Kind::Mapping, node, Open::Key)?,
            Event::CollectionEnd => {
                self.open.pop();
                self.made.close_at(end);
                self.end(end);
            }
        }
        Ok(())
    }
}

fn tree_of(text: &str) -> Result<Tree<Kind>, SyntaxError> {
    let arena = Bump::new();
    let mut parser = Parser::new(text, &arena);
    let expected = text.len() / BYTES_PER_NODE + 1;
    let mut reading = Reading {
        text,
        made: Builder::new(Kind::Document, 0..text.len(), expected),
        open: Vec::new(),
        anchors: FxHashMap::default(),
    };
    loop {
        while let Some(event) = parser.take()? {
            reading.add(event, parser.end())?;
        }
        if !parser.goes_on() {
            return Ok(reading.made.finish());
        }
        reading.anchors.clear();
    }
}

pub fn read(raw: &str) -> Result<Document, SyntaxError> {
    let source = Source::new(raw);
    let tree = tree_of(&source.text)?;
    Ok(Document(tree::Document { source, tree }))
}

pub struct Yaml;

impl Language for Yaml {
    const NAME: &'static str = "yaml";
    const EXTENSIONS: &'static [&'static str] = &["yaml", "yml"];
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
    use super::read;
    use crate::languages::data::{Document, Kind};

    fn shown(document: &Document, id: u32) -> String {
        let node = document.tree.node(id);
        let parts: Vec<String> = document
            .tree
            .children(id)
            .map(|(part, _)| shown(document, part))
            .collect();
        match &node.kind {
            Kind::Document => parts.join(" | "),
            Kind::Mapping => format!("{{{}}}", parts.join(", ")),
            Kind::Pair => parts.join(": "),
            Kind::Sequence => format!("[{}]", parts.join(", ")),
            Kind::Scalar { .. } => document.value(id).expect("a scalar").to_owned(),
            Kind::Alias { target, .. } => format!("*{}", shown(document, target.0)),
            Kind::Missing => "~".to_owned(),
        }
    }

    #[test]
    fn a_tree_holds_the_values_of_its_text() {
        for (text, expected) in [
            ("a: 1\nb:\n  - c\n  - d: e\n", "{a: 1, b: [c, {d: e}]}"),
            ("a:\nb: ''\n", "{a: ~, b: }"),
            ("a: \"x\\ty\"\nb: 'it''s'\n", "{a: x\ty, b: it's}"),
            ("a: |\n  b\n  c\nd: >-\n  e\n  f\n", "{a: b\nc\n, d: e f}"),
            ("- &x a\n- *x\n", "[a, *a]"),
            ("[a, {b: c}, d: e]\n", "[a, {b: c}, {d: e}]"),
            ("? a\n: b\n? c\n", "{a: b, c: ~}"),
            ("a\n---\nb: c\n...\n", "a | {b: c}"),
            ("---\n---\na\n", "~ | a"),
            ("\u{feff}a: 1\r\nb: 2\r\n", "{a: 1, b: 2}"),
            ("# only a comment\n", ""),
            ("", ""),
        ] {
            let document = read(text).expect("the text is YAML");
            assert_eq!(shown(&document, 0), expected, "{text:?}");
        }
    }

    #[test]
    fn a_node_covers_what_is_written_for_it() {
        let text = "a: 1\nbc:\n  - d\n  - \"e\"\nf: [g]\n";
        let document = read(text).expect("the text is YAML");
        let written: Vec<&str> = document
            .tree
            .iter()
            .skip(1)
            .map(|(_, node)| &text[node.start..node.end])
            .collect();
        assert_eq!(
            written,
            [
                "a: 1\nbc:\n  - d\n  - \"e\"\nf: [g]",
                "a: 1",
                "a",
                "1",
                "bc:\n  - d\n  - \"e\"",
                "bc",
                "- d\n  - \"e\"",
                "d",
                "\"e\"",
                "f: [g]",
                "f",
                "[g]",
                "g"
            ]
        );
    }

    #[test]
    fn an_alias_reads_as_the_node_it_names() {
        let document = read("base: &base\n  a: 1\nother: *base\n").expect("the text is YAML");
        let other = document.field(1, "other").expect("the alias");
        let value = document.field(other, "a").expect("the pair of the anchor");
        assert_eq!(document.value(value), Some("1"));
    }

    #[test]
    fn a_broken_text_is_refused_at_its_place() {
        for (text, at) in [
            ("a: [\n", 5),
            ("a: *b\n", 3),
            ("a: b: c\n", 4),
            ("a\n---\n- *x\n", 8),
            ("a: &x 1\n---\nb: *x\n", 15),
        ] {
            assert_eq!(
                read(text).map_err(|error| error.at).err(),
                Some(at),
                "{text:?}"
            );
        }
        for open in ["- ", "? ", "[", "[a: ", "{a: "] {
            assert!(read(&open.repeat(20_000)).is_err(), "{open}");
        }
    }
}
