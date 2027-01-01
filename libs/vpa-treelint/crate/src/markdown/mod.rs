mod kind;
mod math;
mod reading;
mod source;

pub use kind::{Kind, Kinds, LinkKind, Tag};
pub use reading::{Definition, Tree, UndefinedReference};
pub use source::{Source, after_quotes};

use vpa_lintframe::tree::{self, Language, Reading, Shape, Shaped as _, SyntaxError};

pub type Node = tree::Node<Kind>;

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
        let front_matter = source.yaml.map(|(start, end)| (start..end).into());
        let tree = Tree::parse(&source.text, source.body_start).with_front_matter(front_matter);
        Self { source, tree }
    }
}

impl Reading for Document {
    type Kind = Kind;

    fn source(&self) -> &tree::Source {
        &self.source
    }

    fn tree(&self) -> &tree::Tree<Kind> {
        self.tree.inner()
    }
}

pub struct Markdown;

impl Language for Markdown {
    const NAME: &'static str = "markdown";
    const EXTENSIONS: &'static [&'static str] = &["md"];
    type Document = Document;

    fn kinds() -> Vec<Shape> {
        Kind::shapes()
    }

    fn read(raw: &str) -> Result<Document, SyntaxError> {
        Ok(Document::parse(raw))
    }
}

#[cfg(test)]
mod tests {
    use super::Document;

    #[test]
    fn a_fragment_has_no_front_matter() {
        let written = "---\na: 1\n---\n";
        assert_eq!(Document::parse(written).source.body_start, written.len());
        let fragment = Document::fragment(written.to_owned());
        assert_eq!(fragment.source.body_start, 0);
        assert!(fragment.tree.nodes.len() > 1);
    }
}
