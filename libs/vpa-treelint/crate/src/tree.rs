use std::marker::PhantomData;
use std::ops::Range;

use crate::strings::Strings;

pub trait Tag: Copy + Eq {
    fn index(self) -> u32;
}

pub trait Kind {
    type Tag: Tag;

    fn tag(&self) -> Self::Tag;

    fn words(&self, parsed: Option<&str>, strings: &mut Strings) -> [u32; 2];
}

#[derive(Debug, PartialEq, Eq)]
pub struct Kinds<T>(u32, PhantomData<T>);

impl<T> Clone for Kinds<T> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<T> Copy for Kinds<T> {}

impl<T> Default for Kinds<T> {
    fn default() -> Self {
        Self::from_bits(0)
    }
}

impl<T> Kinds<T> {
    pub(crate) const fn from_bits(bits: u32) -> Self {
        Self(bits, PhantomData)
    }

    #[must_use]
    pub const fn meets(self, other: Self) -> bool {
        self.0 & other.0 != 0
    }
}

impl<T: Tag> Kinds<T> {
    #[must_use]
    pub fn and(self, tag: T) -> Self {
        Self::from_bits(self.0 | 1 << tag.index())
    }

    #[must_use]
    pub fn has(self, tag: T) -> bool {
        self.0 >> tag.index() & 1 == 1
    }
}

impl<T: Tag> From<T> for Kinds<T> {
    fn from(tag: T) -> Self {
        Self::default().and(tag)
    }
}

impl<T: Tag, const N: usize> From<[T; N]> for Kinds<T> {
    fn from(tags: [T; N]) -> Self {
        tags.into_iter().fold(Self::default(), Self::and)
    }
}

macro_rules! tagged {
    ($tag:ty) => {
        impl $crate::tree::Tag for $tag {
            fn index(self) -> u32 {
                self as u32
            }
        }

        impl $crate::tree::Kinds<$tag> {
            #[must_use]
            pub const fn of<const N: usize>(tags: [$tag; N]) -> Self {
                let mut bits = 0;
                let mut at = 0;
                while at < N {
                    bits |= 1 << tags[at] as u32;
                    at += 1;
                }
                Self::from_bits(bits)
            }
        }
    };
}

pub(crate) use tagged;

#[derive(Debug, Clone)]
pub struct Node<K: Kind> {
    pub kind: K,
    pub start: usize,
    pub end: usize,
    pub parent: Option<u32>,
    pub above: Kinds<K::Tag>,
    pub after: u32,
}

#[derive(Debug)]
pub struct Tree<K: Kind> {
    pub nodes: Vec<Node<K>>,
    tags: Vec<K::Tag>,
    in_order: bool,
    parsed_texts: Vec<(u32, String)>,
}

pub struct Builder<K: Kind> {
    nodes: Vec<Node<K>>,
    tags: Vec<K::Tag>,
    parsed_texts: Vec<(u32, String)>,
    open: Vec<(u32, Kinds<K::Tag>)>,
}

impl<K: Kind> Builder<K> {
    #[must_use]
    pub fn new(root: K, range: Range<usize>, expected: usize) -> Self {
        let tag = root.tag();
        let mut nodes = Vec::with_capacity(expected);
        nodes.push(Node {
            kind: root,
            start: range.start,
            end: range.end,
            parent: None,
            above: Kinds::default(),
            after: 1,
        });
        let mut tags = Vec::with_capacity(expected);
        tags.push(tag);
        Self {
            nodes,
            tags,
            parsed_texts: Vec::new(),
            open: vec![(0, tag.into())],
        }
    }

    fn top(&self) -> (u32, Kinds<K::Tag>) {
        *self.open.last().expect("the root is never closed")
    }

    #[must_use]
    pub fn above(&self) -> Kinds<K::Tag> {
        self.top().1
    }

    #[must_use]
    pub fn start(&self) -> usize {
        self.nodes[self.top().0 as usize].start
    }

    #[must_use]
    pub const fn depth(&self) -> usize {
        self.open.len() - 1
    }

    pub fn leaf(&mut self, kind: K, range: Range<usize>, parsed: Option<String>) -> u32 {
        let (parent, above) = self.top();
        let id = self.nodes.len() as u32;
        self.tags.push(kind.tag());
        self.nodes.push(Node {
            kind,
            start: range.start,
            end: range.end,
            parent: Some(parent),
            above,
            after: id + 1,
        });
        self.parsed_texts.extend(parsed.map(|text| (id, text)));
        id
    }

    pub fn open(&mut self, kind: K, range: Range<usize>) -> u32 {
        let above = self.above().and(kind.tag());
        let id = self.leaf(kind, range, None);
        self.open.push((id, above));
        id
    }

    pub fn close(&mut self) {
        if self.depth() > 0
            && let Some((closed, _)) = self.open.pop()
        {
            self.nodes[closed as usize].after = self.nodes.len() as u32;
        }
    }

    pub fn close_at(&mut self, end: usize) {
        let (closed, _) = self.top();
        let node = &mut self.nodes[closed as usize];
        node.end = end.max(node.start);
        self.close();
    }

    pub fn nodes_mut(&mut self) -> &mut [Node<K>] {
        &mut self.nodes
    }

    #[must_use]
    pub fn finish(mut self) -> Tree<K> {
        while self.depth() > 0 {
            self.close();
        }
        self.nodes[0].after = self.nodes.len() as u32;
        Tree {
            in_order: self.nodes.is_sorted_by_key(|node| node.start),
            nodes: self.nodes,
            tags: self.tags,
            parsed_texts: self.parsed_texts,
        }
    }
}

impl<K: Kind> Tree<K> {
    pub fn iter(&self) -> impl Iterator<Item = (u32, &Node<K>)> {
        self.nodes.iter().enumerate().map(|(i, n)| (i as u32, n))
    }

    #[must_use]
    pub fn node(&self, id: u32) -> &Node<K> {
        &self.nodes[id as usize]
    }

    #[must_use]
    pub fn parsed_text(&self, id: u32) -> Option<&str> {
        self.parsed_texts
            .binary_search_by_key(&id, |(node, _)| *node)
            .ok()
            .map(|at| self.parsed_texts[at].1.as_str())
    }

    pub fn ancestors(&self, id: u32) -> impl Iterator<Item = (u32, &Node<K>)> {
        std::iter::successors(self.node(id).parent, |&p| self.node(p).parent)
            .map(|p| (p, self.node(p)))
    }

    pub fn descendants(&self, id: u32) -> impl Iterator<Item = (u32, &Node<K>)> {
        (id + 1..self.node(id).after).map(|within| (within, self.node(within)))
    }

    pub fn children(&self, id: u32) -> impl Iterator<Item = (u32, &Node<K>)> {
        let first = id + 1;
        let parent = self.node(id);
        std::iter::successors(
            (first < parent.after).then(|| (first, self.node(first))),
            |last| self.next_sibling(last.0),
        )
    }

    #[must_use]
    pub fn only_child(&self, id: u32) -> Option<(u32, &Node<K>)> {
        self.children(id)
            .next()
            .filter(|(_, child)| child.after == self.node(id).after)
    }

    #[must_use]
    pub fn next_sibling(&self, id: u32) -> Option<(u32, &Node<K>)> {
        let node = self.node(id);
        (node.after < self.node(node.parent?).after).then(|| (node.after, self.node(node.after)))
    }

    #[must_use]
    pub fn inside(&self, id: u32, kinds: impl Into<Kinds<K::Tag>>) -> bool {
        self.node(id).above.meets(kinds.into())
    }

    pub fn between(&self, start: usize, end: usize) -> impl Iterator<Item = (u32, &Node<K>)> {
        let first = if self.in_order {
            self.nodes.partition_point(|node| node.start < start)
        } else {
            0
        };
        (first as u32..)
            .zip(&self.nodes[first..])
            .take_while(move |(_, node)| !self.in_order || node.start <= end)
            .filter(move |(_, node)| start <= node.start && node.end <= end)
    }

    pub fn of(&self, kinds: impl Into<Kinds<K::Tag>>) -> impl Iterator<Item = (u32, &Node<K>)> {
        let kinds = kinds.into();
        self.tags
            .iter()
            .zip(&self.nodes)
            .enumerate()
            .filter(move |(_, (tag, _))| kinds.has(**tag))
            .map(|(id, (_, node))| (id as u32, node))
    }
}
