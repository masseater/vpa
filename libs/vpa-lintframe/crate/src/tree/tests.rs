use crate::narrow::narrow;
use std::ops::Range;

use serde_json::{Value, json};

use super::transfer::{HEADER_WORDS, NODE_WORDS};
use super::values::{Texts, Value as _};
use super::{
    Builder, Document, Language, NodeId, Shape, Shaped as _, Source, Span, SyntaxError,
    TreeContext, TreeRule, encode, whole,
};
use crate::{Input, NoOptions, run};

crate::choices! {
    enum Ending { None, FullStop }
}

crate::kinds! {
    enum Kind, Tag {
        Document { first: Option<Span> },
        Sentence { ending: Ending },
        Word { length: u32, is_long: bool, before: Option<NodeId> } as whole,
    }
}

struct Prose;

impl Language for Prose {
    const NAME: &'static str = "prose";
    const EXTENSIONS: &'static [&'static str] = &["txt"];
    type Document = Document<Kind>;

    fn kinds() -> Vec<Shape> {
        Kind::shapes()
    }

    fn read(raw: &str) -> Result<Self::Document, SyntaxError> {
        let source = Source::new(raw);
        if let Some(at) = source.text.find('!') {
            let message = "Do not shout".to_owned();
            return Err(SyntaxError { at, message });
        }
        let text = source.text.as_str();
        let first = (!text.is_empty()).then(|| (0..1).into());
        let mut tree = Builder::new(Kind::Document { first }, 0..text.len(), 1);
        let mut before = None;
        for index in 0..source.line_count() {
            let (start, end) = source.line_range(index);
            let line = source.line(index);
            let ending = if line.ends_with('.') {
                Ending::FullStop
            } else {
                Ending::None
            };
            tree.open(Kind::Sentence { ending }, start..end);
            let mut at = start;
            for word in line.trim_end_matches('.').split(' ') {
                let range = at..at + word.len();
                at = range.end + 1;
                let parsed = word.contains('~').then(|| word.replace('~', " "));
                let kind = Kind::Word {
                    length: narrow(word.len()),
                    is_long: word.len() > 4,
                    before,
                };
                before = Some(NodeId(tree.leaf(kind, range, parsed)));
            }
            tree.close();
        }
        let tree = tree.finish();
        Ok(Document { source, tree })
    }
}

fn words(bytes: &[u8]) -> Vec<u32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|chunk| u32::from_le_bytes(*chunk))
        .collect()
}

#[test]
fn the_kinds_of_a_language_are_listed_with_their_values() {
    assert_eq!(
        serde_json::to_value(Prose::kinds()).expect("the kinds"),
        json!([
            ["document", [["first", { "optional": "text" }]]],
            ["sentence", [["ending", ["none", "fullStop"]]]],
            [
                "word",
                [
                    ["value", "text"],
                    ["length", "number"],
                    ["isLong", "flag"],
                    ["before", { "optional": "node" }]
                ]
            ]
        ])
    );
}

#[test]
fn a_tree_is_written_with_links_and_values() {
    let Document { source, tree } = Prose::read("a~b longer.\né").expect("prose");
    let bytes = encode(&tree, &source);
    let all = words(&bytes);
    let text_length = narrow(source.text.len());
    assert_eq!(all[..HEADER_WORDS], [6, 30, 2, text_length]);
    let node = |id: usize| &all[HEADER_WORDS + id * NODE_WORDS..][..NODE_WORDS];
    assert_eq!(node(0), [0, 0, text_length, 0, 2, 0, 0]);
    assert_eq!(node(1), [1, 0, 11, 1, 3, 5, 2]);
    assert_eq!(node(3), [2, 4, 10, 2, 0, 0, 12]);
    let values = &all[HEADER_WORDS + 6 * NODE_WORDS..][..30];
    assert_eq!(values[..2], [0, 1]);
    assert_eq!(values[2..4], [1, 0]);
    assert_eq!(values[4..6], [text_length, 3]);
    assert_eq!(values[10..12], [u32::MAX; 2]);
    assert_eq!(values[12..14], [4, 6]);
    let length = u64::from(values[14]) | u64::from(values[15]) << 32;
    assert_eq!(f64::from_bits(length).to_bits(), 6f64.to_bits());
    assert_eq!(values[16..20], [1, 0, 2, 0]);
    assert!(bytes.ends_with("a~b longer.\néa b".as_bytes()));
}

#[test]
fn a_node_gives_its_own_text() {
    let Document { source, tree } = Prose::read("a~b c").expect("prose");
    let own = |id| tree.own_text(id, &source.text);
    assert_eq!([own(1), own(2), own(3)], [None, Some("a b"), Some("c")]);
}

#[test]
fn sets_of_kinds_answer_what_is_around_a_node() {
    let Document { tree, .. } = Prose::read("a b\nc").expect("prose");
    assert_eq!(tree.of(Tag::Word).count(), 3);
    assert_eq!(tree.of([Tag::Word, Tag::Sentence]).count(), 5);
    assert!(tree.inside(2, Tag::Sentence));
    assert!(!tree.inside(1, Tag::set([Tag::Word, Tag::Sentence])));
    assert_eq!(tree.next_sibling(1).map(|(id, _)| id), Some(4));
}

struct Short;

impl TreeRule for Short {
    type Language = Prose;
    type Options = NoOptions;
    const NAME: &'static str = "short";
    const DESCRIPTION: &'static str = "Writes short words";
    const VISITS: &'static [&'static str] = &["word"];

    fn run_once(&self, context: &mut TreeContext<'_, Self>) {
        let count = context.tree().of(Tag::Sentence).count();
        context.report(0..2, format!("{count} sentences"));
    }

    fn run(&self, id: u32, context: &mut TreeContext<'_, Self>) {
        let Range { start, end } = context.node(id).start..context.node(id).end;
        if let Kind::Word { is_long: true, .. } = context.node(id).kind {
            let fix = (start..end, "x\n".to_owned());
            context.report_with_fix(start..end, context.text_of(id).to_owned(), fix);
        }
    }
}

struct Misspelt;

impl TreeRule for Misspelt {
    type Language = Prose;
    type Options = NoOptions;
    const NAME: &'static str = "misspelt";
    const DESCRIPTION: &'static str = "Visits a kind that is not there";
    const VISITS: &'static [&'static str] = &["wrod"];
}

fn input(files: &Value) -> Input<Value> {
    serde_json::from_value(json!({ "root": "/r", "files": files, "read": {} })).expect("the input")
}

#[test]
fn a_rule_reports_at_the_place_in_the_file_as_it_is_written() {
    let files = json!([
        { "path": "a.txt", "text": "\u{feff}é\r\n😀 longer" },
        { "path": "shouts.txt", "text": "longer!" },
        { "path": "a.md", "text": "longer" },
        { "path": "atxt", "text": "longer" },
    ]);
    let findings = run(&Short, &input(&files), &json!({})).expect("the findings");
    assert_eq!(
        serde_json::to_value(findings).expect("findings"),
        json!([
            { "file": "a.txt", "line": 1, "column": 1, "length": 1, "message": "2 sentences" },
            {
                "file": "a.txt",
                "line": 2,
                "column": 4,
                "length": 6,
                "message": "longer",
                "fix": { "start": 6, "end": 12, "text": "x\r\n" }
            },
            { "file": "shouts.txt", "line": 1, "column": 7, "message": "Do not shout" },
        ])
    );
}

#[test]
fn a_rule_that_visits_an_unknown_kind_is_refused() {
    let refused = run(&Misspelt, &input(&json!([])), &json!({})).expect_err("no such kind");
    assert_eq!(refused, "prose has no kind of node named wrod");
}

#[test]
fn a_file_is_read_once_for_each_language() {
    let made = input(&json!([{ "path": "a.txt", "text": "a" }]));
    let [first, second] = [(); 2].map(|()| made.files[0].read_as::<Prose>());
    assert!(std::sync::Arc::ptr_eq(&first, &second));
}

#[test]
fn a_large_number_is_written_as_the_nearest_double() {
    for (number, nearest) in [
        (7, 7.0),
        (1 << 32, 4_294_967_296.0),
        ((1 << 53) + 1, 9_007_199_254_740_992.0),
        ((1 << 53) + 3, 9_007_199_254_740_996.0),
        (u64::MAX, 18_446_744_073_709_551_616.0),
    ] {
        let mut texts = Texts::new(0);
        assert_eq!(number.words(&mut texts), f64::words(&nearest, &mut texts));
    }
}
