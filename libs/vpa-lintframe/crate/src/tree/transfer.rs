use super::kinds::{Given, Kind, Tag as _};
use super::nodes::Tree;
use super::source::Source;
use super::values::Texts;

pub const HEADER_WORDS: usize = 4;
pub const NODE_WORDS: usize = 7;
pub const NONE: u32 = 0;

const fn word(value: usize) -> u32 {
    value as u32
}

fn plus_one(value: Option<u32>) -> u32 {
    value.map_or(NONE, |id| id + 1)
}

#[must_use]
pub fn encode<K: Kind>(tree: &Tree<K>, source: &Source) -> Vec<u8> {
    let text = source.text.as_str();
    let nodes = tree.nodes.as_slice();
    let mut texts = Texts::new(text.len());
    let mut values = Vec::new();
    let mut records = Vec::with_capacity(nodes.len() * NODE_WORDS);
    for (id, node) in tree.iter() {
        records.extend_from_slice(&[
            u32::from(node.kind.tag().code()),
            word(node.start),
            word(node.end),
            plus_one(node.parent),
            plus_one((node.after > id + 1).then_some(id + 1)),
            plus_one(tree.next_sibling(id).map(|(next, _)| next)),
            word(values.len()),
        ]);
        let given = Given {
            range: node.start..node.end,
            parsed: tree.parsed_text(id),
        };
        node.kind.write(given, &mut texts, &mut values);
    }
    let made = texts.into_bytes();
    let header: [u32; HEADER_WORDS] = [
        word(nodes.len()),
        word(values.len()),
        word(source.line_starts.len()),
        word(text.len()),
    ];
    let words = header.len() + records.len() + values.len() + source.line_starts.len();
    let mut out = Vec::with_capacity(words * 4 + text.len() + made.len());
    let lines = source.line_starts.iter().map(|&start| word(start));
    for value in header.into_iter().chain(records).chain(values).chain(lines) {
        out.extend_from_slice(&value.to_le_bytes());
    }
    out.extend_from_slice(text.as_bytes());
    out.extend_from_slice(&made);
    out
}
