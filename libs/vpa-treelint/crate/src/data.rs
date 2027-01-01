use std::ops::{Deref, Range};

use vpa_lintframe::tree::{self, NodeId, Reading, Source};

pub use vpa_lintframe::tree::SyntaxError;

vpa_lintframe::choices! {
    pub enum Style {
        Plain,
        SingleQuoted,
        DoubleQuoted,
        Literal,
        Folded,
    }
}

vpa_lintframe::kinds! {
    pub enum Kind, Tag {
        Document,
        Mapping,
        Pair,
        Sequence,
        Scalar { style: Style } as inside_quotes,
        Alias { name: String, target: NodeId },
        Missing,
    }
}

impl Style {
    const fn quote_length(self) -> usize {
        match self {
            Self::SingleQuoted | Self::DoubleQuoted => 1,
            _ => 0,
        }
    }

    const fn inside(self, range: &Range<usize>) -> Range<usize> {
        let quote = self.quote_length();
        let end = range.end.saturating_sub(quote);
        if range.start + quote <= end {
            range.start + quote..end
        } else {
            range.start..range.end
        }
    }
}

const fn inside_quotes(kind: &Kind, range: Range<usize>) -> Range<usize> {
    match kind {
        Kind::Scalar { style } => style.inside(&range),
        _ => range,
    }
}

pub type Kinds = tree::Kinds<Tag>;

pub type Node = tree::Node<Kind>;

pub type Tree = tree::Tree<Kind>;

#[derive(Debug)]
pub struct Document(pub tree::Document<Kind>);

impl Deref for Document {
    type Target = tree::Document<Kind>;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Reading for Document {
    type Kind = Kind;

    fn source(&self) -> &Source {
        &self.0.source
    }

    fn tree(&self) -> &Tree {
        &self.0.tree
    }
}

pub(crate) fn unlike_source(
    text: &str,
    range: Range<usize>,
    style: Style,
    value: &str,
) -> Option<String> {
    (&text[style.inside(&range)] != value).then(|| value.to_owned())
}

impl Document {
    #[must_use]
    pub fn value(&self, id: u32) -> Option<&str> {
        self.tree.own_text(id, &self.source.text)
    }

    #[must_use]
    pub fn resolved(&self, id: u32) -> u32 {
        match self.tree.node(id).kind {
            Kind::Alias { target, .. } => target.0,
            _ => id,
        }
    }

    pub fn pairs(&self, id: u32) -> impl Iterator<Item = (u32, u32)> {
        let mapping = self.resolved(id);
        self.tree
            .children(mapping)
            .filter(|(_, child)| child.kind == Kind::Pair)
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
}
