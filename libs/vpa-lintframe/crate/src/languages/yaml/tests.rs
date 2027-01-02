use crate::narrow::narrow;
use bumpalo::Bump;

use super::{Event, Mark, Parser, ScanError, Style, read};

fn place(text: &str, at: Mark) -> String {
    let written = &text[at.row_start..at.byte];
    format!("{}:{}", at.row + 1, written.encode_utf16().count() + 1)
}

fn outline(text: &str) -> Result<String, ScanError> {
    let arena = Bump::new();
    let mut parser = Parser::new(text, &arena);
    let mut shown = String::new();
    let mut ends = Vec::new();
    while let Some(event) = parser.take()? {
        if !matches!(event, Event::CollectionEnd)
            && !shown.is_empty()
            && !shown.ends_with(['{', '['])
        {
            shown.push(' ');
        }
        match event {
            Event::Alias { at, .. } => shown += &(place(text, at) + "*"),
            Event::Missing { at } => {
                let follows_colon = text.as_bytes().get(at.byte) == Some(&b':');
                let at = if follows_colon {
                    at.after_one_byte()
                } else {
                    at
                };
                shown += &(place(text, at) + "\"\"");
            }
            Event::Scalar {
                node,
                style,
                text: value,
            } => {
                let mark = match style {
                    Style::Plain => "",
                    Style::SingleQuoted => "'",
                    Style::DoubleQuoted => "\"",
                    Style::Literal => "|",
                    Style::Folded => ">",
                };
                let value = format!("{mark}{value:?}");
                shown += &(place(text, node.at) + &value);
            }
            Event::SequenceStart(node) => {
                shown += &(place(text, node.at) + "[");
                ends.push(']');
            }
            Event::MappingStart(node) => {
                shown += &(place(text, node.at) + "{");
                ends.push('}');
            }
            Event::CollectionEnd => shown.extend(ends.pop()),
        }
    }
    Ok(shown)
}

#[test]
fn reads_each_node_at_its_place() {
    for (text, tree) in [
        (
            "{a, b: , ? c : d, \"e\":f, ? g, : h, ? }\n",
            r#"1:1{1:2"a" 1:3"" 1:5"b" 1:7"" 1:12"c" 1:16"d" 1:19""e" 1:23"f" 1:28"g" 1:29"" 1:32"" 1:33"h" 1:38"" 1:38""}"#,
        ),
        (
            "\"\\0\\a\\b\\t\\n\\v\\f\\r\\e\\ \\\"\\/\\\\\\N\\_\\L\\P\\u3042\\U0001f600\"\n",
            r#"1:1""\0\u{7}\u{8}\t\n\u{b}\u{c}\r\u{1b} \"/\\\u{85}\u{a0}\u{2028}\u{2029}あ😀""#,
        ),
        ("? |\n  a\n: b\n", r#"1:1{1:3|"a\n" 3:3"b"}"#),
        ("a\n\ta\n", r#"1:1"a a""#),
        ("|\n...\n", r#"1:1|"""#),
        (
            "[a:b, c::d, :e, -f, ?g]\n",
            r#"1:1[1:2"a:b" 1:7"c::d" 1:13":e" 1:17"-f" 1:21"?g"]"#,
        ),
        (
            "[a: , b: ]\n",
            r#"1:1[1:2{1:2"a" 1:4""} 1:7{1:7"b" 1:9""}]"#,
        ),
        ("k:\n  '\n \ta'\n", r#"1:1{1:1"k" 2:3'" a"}"#),
        ("a: [b,\n\tc]\n", r#"1:1{1:1"a" 1:4[1:5"b" 2:2"c"]}"#),
        ("a: |+\n\n", r#"1:1{1:1"a" 1:4|"\n"}"#),
        (">-\n ...\n ", r#"1:1>"...""#),
        ("a\n%YAML 1.1\n---\nb\n", r#"1:1"a %YAML 1.1""#),
        (
            "a: |\n    \n  \nb: c\n",
            r#"1:1{1:1"a" 1:4|"" 4:1"b" 4:4"c"}"#,
        ),
        ("-\n", r#"1:1[1:2""]"#),
        ("-\ta\n", r#"1:1[1:3"a"]"#),
        ("[|a]\n", r#"1:1[1:2"|a"]"#),
        ("[>a]\n", r#"1:1[1:2">a"]"#),
        ("&a\nb: *a\n", r#"1:1{2:1"b" 2:4*}"#),
        ("\"a\\\n\n b\"\n", r#"1:1""a\nb""#),
        ("{a:,b: c}\n", r#"1:1{1:2"a" 1:4"" 1:5"b" 1:8"c"}"#),
        ("Ａ: a\n一: b\n", r#"1:1{1:1"Ａ" 1:4"a" 2:1"一" 2:4"b"}"#),
        ("a: b\n...\n# c\n", r#"1:1{1:1"a" 1:4"b"}"#),
        ("a: b # c\nd: e\n", r#"1:1{1:1"a" 1:4"b" 2:1"d" 2:4"e"}"#),
        ("- &a\n- !b\n- *a\n", r#"1:1[1:3"" 2:3"" 3:3*]"#),
        (
            "? a\n: b\n? c\n? - d\n: - e\n",
            r#"1:1{1:3"a" 2:3"b" 3:3"c" 4:1"" 4:3[4:5"d"] 5:3[5:5"e"]}"#,
        ),
    ] {
        assert_eq!(outline(text).ok().as_deref(), Some(tree), "{text}");
    }
}

const REFUSALS: &[(&str, (u32, u32), &str)] = &[
    (
        "[:[a]]\n",
        (1, 1),
        "':' may not precede any of `[{` in flow mapping",
    ),
    (
        ":\t- a\n",
        (1, 2),
        "':' must be followed by a valid YAML whitespace",
    ),
    (
        "a: b\u{feff}\n",
        (1, 4),
        "a byte order mark must not appear inside a document",
    ),
    (
        "%FOO\n\u{feff}---\na\n",
        (2, 0),
        "a byte order mark must not appear inside a document",
    ),
    (
        "---\n\u{feff}a\n",
        (2, 0),
        "a byte order mark must not appear inside a document",
    ),
    (
        "a:\n\u{feff}b: c\n",
        (2, 0),
        "a byte order mark must not appear inside a document",
    ),
    (
        "a: b # c\n  d\n",
        (1, 5),
        "comment intercepting the multiline text",
    ),
    (
        "- [a]#b\n",
        (1, 5),
        "comments must be separated from other tokens by whitespace",
    ),
    (
        ":...\n#\na\n",
        (3, 0),
        "did not find expected <document start>",
    ),
    ("a: !b !c d\n", (1, 6), "did not find expected key"),
    ("a: &b &c d\n", (1, 6), "did not find expected key"),
    ("[? ],: \n", (1, 5), "did not find expected node content"),
    (
        "[a, [b], {c: d}, e: f, ? g : h, \"i\":j, [k]: l, : m]\n",
        (1, 47),
        "did not find expected node content",
    ),
    (
        "%YAML 1.1\n%YAML 1.1\n---\na\n",
        (2, 0),
        "duplicate version directive",
    ),
    ("a: \0b\n", (1, 3), "found unprintable character"),
    (
        "a: ['b'\n: c]\n",
        (2, 0),
        "illegal placement of ':' indicator",
    ),
    ("%TAG ! {\n---\na\n", (1, 0), "invalid global tag character"),
    (
        ":\t? a\n",
        (1, 2),
        "mapping keys are not allowed in this context",
    ),
    (
        "a: b\n%YAML 1.1\n---\nb\n",
        (2, 0),
        "missing explicit document end marker before directive",
    ),
    (
        "a: [-]\n",
        (1, 4),
        "plain scalar cannot start with '-' followed by ,[]{}",
    ),
    ("a: b\nc", (3, 0), "simple key expected"),
    (
        "a:\n  b: \"c\n\td\"\n",
        (3, 0),
        "tab cannot be used as indentation",
    ),
    ("? #\n\t\n", (2, 0), "tabs disallowed in this context"),
    (
        "a:\n  b:\n  \t c\n",
        (3, 4),
        "tabs disallowed within this context (block indentation)",
    ),
    ("a: !x!y b\n", (1, 3), "the handle wasn't declared"),
    ("a: %b\n", (1, 3), "unexpected character: `%'"),
    ("a: @b\n", (1, 3), "unexpected character: `@'"),
    ("a: `b\n", (1, 3), "unexpected character: ``'"),
    (
        "%YAML\n---\na\n",
        (1, 0),
        "while scanning a YAML directive, did not find expected version number",
    ),
    (
        "? a\n\tb\n",
        (1, 2),
        "while scanning a plain scalar, found a tab",
    ),
    (
        "a: \"b\n---\nc\"\n",
        (1, 3),
        "while scanning a quoted scalar, found unexpected document indicator",
    ),
    (
        "a: |\n    \n  b\n",
        (3, 2),
        "wrongly indented line in block scalar",
    ),
];

#[test]
fn refuses_what_yaml_does_not_allow() {
    for &(text, at, message) in REFUSALS {
        let ScanError { at: found, info } = outline(text).expect_err(text);
        let column = narrow(text[found.line_start..found.byte].encode_utf16().count());
        assert_eq!(
            ((narrow(found.line), column), info),
            (at, message),
            "{text}"
        );
    }
}

#[test]
fn reads_a_key_of_up_to_1024_characters() {
    let is_read = |key: String| outline(&format!("a: b\n{key}: c\n")).is_ok();
    assert!(is_read("k".repeat(1_024)));
    assert!(!is_read("k".repeat(1_025)));
    assert!(is_read(format!("'{}'", "é".repeat(1_022))));
}

#[test]
fn folds_and_chomps_the_text_of_a_scalar() {
    for (text, value) in [
        ("|\n a\n  b\n\n c\n\n", "a\n b\n\nc\n"),
        (">\n a\n b\n\n c\n  d\n e\n", "a b\nc\n d\ne\n"),
        ("|+\n a\n\n", "a\n\n"),
        ("|-\n a\n\n", "a"),
        ("|2-\n   a\n", " a"),
        ("|\n a", "a"),
        (">\n a\n b", "a b"),
        ("|+\n a", "a"),
        ("|\n a\n ", "a\n"),
        ("|+\n a\n ", "a\n"),
        ("|+\n ", ""),
        ("|+\n\n ", "\n"),
        ("a\n  b\n\n  c", "a b\nc"),
        ("'it''s\n\n  x'", "it's\nx"),
        ("\"a\\x41\\u00e9\\\n  b\\tc\"", "aAéb\tc"),
    ] {
        let document = read(text).expect(text);
        assert_eq!(document.value(1), Some(value), "{text}");
    }
}

#[test]
fn every_short_run_of_indicators_is_read_into_nested_nodes_or_refused() {
    let parts = [
        "a", "- ", "? ", ": ", ":", ",", "[", "]", "{", "}", "&a ", "*a", "!t ", "|", ">-", "'",
        "\"", "\\", "#", " ", "\t", "\n", "\r", "\n  ", "---", "...\n", "%", "%é", "é", "\u{feff}",
        "\0",
    ];
    let count = parts.len();
    for run in 0..count.pow(3) {
        let digits = [run / count.pow(2), run / count, run];
        let text = digits.map(|digit| parts[digit % count]).concat();
        let document = match read(&text) {
            Ok(document) => document,
            Err(error) => {
                assert!(error.at <= text.len(), "{text:?}");
                continue;
            }
        };
        for (_, node) in document.tree.iter().skip(1) {
            let parent = document.tree.node(node.parent.expect("a parent"));
            assert!(
                parent.start <= node.start && node.start <= node.end && node.end <= parent.end,
                "{text:?} {node:?} in {parent:?}"
            );
            assert!(
                document.source.text.get(node.start..node.end).is_some(),
                "{text:?}"
            );
        }
    }
}
