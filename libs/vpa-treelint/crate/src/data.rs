use std::ops::Range;

use crate::source::Source;
use crate::strings::{NONE, Strings};
use crate::transfer;
use crate::tree::{self, Kind as _};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Style {
    Plain,
    SingleQuoted,
    DoubleQuoted,
    Literal,
    Folded,
}

impl Style {
    #[must_use]
    pub const fn code(self) -> u32 {
        self as u32
    }

    const fn quote_length(self) -> usize {
        match self {
            Self::SingleQuoted | Self::DoubleQuoted => 1,
            _ => 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    Document,
    Mapping,
    Pair,
    Sequence,
    Scalar { style: Style },
    Alias { name: String, target: u32 },
    Missing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Tag {
    Document,
    Mapping,
    Pair,
    Sequence,
    Scalar,
    Alias,
    Missing,
}

tree::tagged!(Tag);

pub type Kinds = tree::Kinds<Tag>;

pub type Node = tree::Node<Kind>;

pub type Tree = tree::Tree<Kind>;

impl tree::Kind for Kind {
    type Tag = Tag;

    fn tag(&self) -> Tag {
        match self {
            Self::Document => Tag::Document,
            Self::Mapping => Tag::Mapping,
            Self::Pair => Tag::Pair,
            Self::Sequence => Tag::Sequence,
            Self::Scalar { .. } => Tag::Scalar,
            Self::Alias { .. } => Tag::Alias,
            Self::Missing => Tag::Missing,
        }
    }

    fn words(&self, parsed: Option<&str>, strings: &mut Strings) -> [u32; 2] {
        match self {
            Self::Scalar { style } => [
                parsed.map_or(NONE, |text| strings.add(text) + 1),
                style.code(),
            ],
            Self::Alias { name, target } => [strings.add(name), target + 1],
            _ => [NONE; 2],
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyntaxError {
    pub at: usize,
    pub message: String,
}

#[derive(Debug)]
pub struct Document {
    pub source: Source,
    pub tree: Tree,
}

fn inside_quotes(written: &str, style: Style) -> &str {
    let quote = style.quote_length();
    written
        .get(quote..written.len().saturating_sub(quote))
        .unwrap_or(written)
}

pub(crate) fn unlike_source(
    text: &str,
    range: Range<usize>,
    style: Style,
    value: &str,
) -> Option<String> {
    (inside_quotes(&text[range], style) != value).then(|| value.to_owned())
}

impl Document {
    #[must_use]
    pub fn value(&self, id: u32) -> Option<&str> {
        let node = self.tree.node(id);
        match node.kind {
            Kind::Scalar { style } => {
                Some(self.tree.parsed_text(id).unwrap_or_else(|| {
                    inside_quotes(&self.source.text[node.start..node.end], style)
                }))
            }
            _ => None,
        }
    }

    #[must_use]
    pub fn resolved(&self, id: u32) -> u32 {
        match self.tree.node(id).kind {
            Kind::Alias { target, .. } => target,
            _ => id,
        }
    }

    pub fn pairs(&self, id: u32) -> impl Iterator<Item = (u32, u32)> {
        let mapping = self.resolved(id);
        self.tree
            .children(mapping)
            .filter(|(_, child)| child.kind.tag() == Tag::Pair)
            .filter_map(|(pair, _)| {
                let mut parts = self.tree.children(pair).map(|(part, _)| part);
                Some((parts.next()?, parts.next()?))
            })
    }

    #[must_use]
    pub fn field(&self, id: u32, name: &str) -> Option<u32> {
        self.pairs(id)
            .find(|&(key, _)| self.value(self.resolved(key)) == Some(name))
            .map(|(_, value)| value)
    }

    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        transfer::encode(&self.tree, &self.source, None)
    }
}
