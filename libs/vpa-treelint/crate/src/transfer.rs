use crate::source::Source;
use crate::strings::{NONE, Strings};
use crate::tree::{Kind, Tag, Tree};

pub const HEADER_WORDS: usize = 7;
pub const NODE_WORDS: usize = 8;

const fn word(value: usize) -> u32 {
    value as u32
}

fn plus_one(value: Option<u32>) -> u32 {
    value.map_or(NONE, |id| id + 1)
}

const fn padded(length: usize) -> usize {
    length.div_ceil(4) * 4
}

#[must_use]
pub fn encode<K: Kind>(
    tree: &Tree<K>,
    source: &Source,
    front_matter: Option<(usize, usize)>,
) -> Vec<u8> {
    let text = source.text.as_str();
    let line_starts = source.line_starts.as_slice();
    let (yaml_start, yaml_end) = front_matter.unwrap_or((0, 0));
    let nodes = tree.nodes.as_slice();
    let mut strings = Strings::default();
    let mut records = Vec::with_capacity(nodes.len() * NODE_WORDS);
    for (id, node) in tree.iter() {
        let [first, second] = node.kind.words(tree.parsed_text(id), &mut strings);
        records.extend_from_slice(&[
            node.kind.tag().index(),
            word(node.start),
            word(node.end),
            plus_one(node.parent),
            plus_one((node.after > id + 1).then_some(id + 1)),
            plus_one(tree.next_sibling(id).map(|(next, _)| next)),
            first,
            second,
        ]);
    }
    let header: [u32; HEADER_WORDS] = [
        word(nodes.len()),
        word(strings.len()),
        word(line_starts.len()),
        word(text.len()),
        word(strings.blob.len()),
        word(yaml_start),
        word(yaml_end),
    ];
    let words = header.len() + records.len() + strings.spans.len() + line_starts.len();
    let mut out = Vec::with_capacity(words * 4 + padded(text.len()) + padded(strings.blob.len()));
    let lines = line_starts.iter().map(|&start| word(start));
    for value in header
        .into_iter()
        .chain(records)
        .chain(strings.spans)
        .chain(lines)
    {
        out.extend_from_slice(&value.to_le_bytes());
    }
    out.extend_from_slice(text.as_bytes());
    out.resize(padded(out.len()), 0);
    out.extend_from_slice(&strings.blob);
    out
}
