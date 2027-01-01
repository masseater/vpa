mod kind;
mod math;
mod source;
mod tree;

pub use kind::{Kind, Kinds, LinkKind, Tag};
pub use source::{Source, after_quotes};
pub use tree::{Definition, Tree, UndefinedReference};

use crate::transfer;

pub type Node = crate::tree::Node<Kind>;

pub struct Document {
    pub source: Source,
    pub tree: Tree,
}

impl Document {
    #[must_use]
    pub fn parse(raw: &str) -> Self {
        Self::of(Source::new(raw))
    }

    #[must_use]
    pub fn fragment(text: String) -> Self {
        Self::of(Source::fragment(text))
    }

    #[must_use]
    pub fn of(source: Source) -> Self {
        let tree = Tree::parse(&source.text, source.body_start);
        Self { source, tree }
    }

    #[must_use]
    pub fn encode(&self) -> Vec<u8> {
        transfer::encode(&self.tree, &self.source, self.source.yaml)
    }
}

#[cfg(test)]
mod tests {
    use super::{Document, Tag};
    use crate::strings::NONE;
    use crate::transfer::{HEADER_WORDS, NODE_WORDS};

    fn words(bytes: &[u8]) -> Vec<u32> {
        bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|chunk| u32::from_le_bytes(*chunk))
            .collect()
    }

    #[test]
    fn writes_nodes_with_links_to_parent_child_and_sibling() {
        let document = Document::parse("# Title\n\nSee [docs](a.md \"T\").\n");
        let tree = &document.tree;
        let bytes = document.encode();
        let all = words(&bytes);
        assert_eq!(all[0] as usize, tree.nodes.len());
        assert_eq!(all[2] as usize, document.source.line_starts.len());
        assert_eq!(all[3] as usize, document.source.text.len());
        let node = |id: usize| &all[HEADER_WORDS + id * NODE_WORDS..][..NODE_WORDS];
        assert_eq!(node(0)[0], Tag::Document as u32);
        assert_eq!(node(0)[3], NONE);
        assert_eq!(node(1)[0], Tag::Heading as u32);
        assert_eq!((node(1)[6], node(1)[7]), (1, 0));
        assert_eq!(node(1)[5], 4);
        assert_eq!(node(0)[4], 2);
        let link = (0..tree.nodes.len())
            .find(|&id| node(id)[0] == Tag::Link as u32)
            .expect("link");
        assert_eq!(node(link)[6], 0);
    }

    #[test]
    fn writes_the_text_of_a_node_only_where_it_differs_from_the_source() {
        let document = Document::parse("a `b`\n");
        let tree = &document.tree;
        let bytes = document.encode();
        let all = words(&bytes);
        let firsts: Vec<u32> = (0..tree.nodes.len())
            .map(|id| all[HEADER_WORDS + id * NODE_WORDS + 6])
            .collect();
        assert_eq!(firsts, [0, 0, 0, 1]);
        assert_eq!(all[1], 1);
        assert!(bytes.ends_with(b"b"));
    }

    #[test]
    fn writes_the_lines_and_the_text_after_the_nodes() {
        let bytes = Document::parse("---\na: 1\n---\n").encode();
        let all = words(&bytes);
        assert_eq!(&all[..HEADER_WORDS], &[1, 0, 4, 13, 0, 4, 8]);
        let lines = HEADER_WORDS + NODE_WORDS;
        assert_eq!(&all[lines..][..4], &[0, 4, 9, 13]);
        assert_eq!(&bytes[(lines + 4) * 4..][..13], b"---\na: 1\n---\n");
    }

    #[test]
    fn a_fragment_has_no_front_matter() {
        let written = "---\na: 1\n---\n";
        assert_eq!(Document::parse(written).source.body_start, written.len());
        let fragment = Document::fragment(written.to_owned());
        assert_eq!(fragment.source.body_start, 0);
        assert!(fragment.tree.nodes.len() > 1);
    }
}
