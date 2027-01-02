use crate::narrow::narrow;
use tree_sitter::{Language as Grammar, Parser, TreeCursor};

use super::kinds::Shape;
use super::language::{Document, SyntaxError};
use super::named::Named;
use super::nodes::{Builder, Tree};
use super::source::Source;
use super::values::Type;

pub use tree_sitter;

const ERROR: &str = "ERROR";
const EXTRA: &str = "extra";
const FIELD: &str = "field";
const MISSING: &str = "missing";
const BYTES_PER_NODE: usize = 4;

#[derive(Debug)]
pub struct Shapes {
    shapes: Vec<Shape>,
    codes: Vec<u16>,
}

fn shown(grammar: &Grammar, id: u16) -> String {
    let name = grammar.node_kind_for_id(id).unwrap_or_default();
    if grammar.node_kind_is_named(id) {
        name.to_owned()
    } else {
        format!("\"{name}\"")
    }
}

impl Shapes {
    #[must_use]
    pub fn of(grammar: &Grammar) -> Self {
        let fields: Vec<String> = (1..=narrow(grammar.field_count()))
            .map(|id| grammar.field_name_for_id(id).unwrap_or_default().to_owned())
            .collect();
        let shape = |name: String| {
            let field = Type::Optional(Box::new(Type::Choice(fields.clone())));
            Shape::new(
                name,
                [(FIELD, field), (EXTRA, Type::Flag), (MISSING, Type::Flag)],
            )
        };
        let mut shapes = vec![shape(ERROR.to_owned())];
        let codes = (0..narrow(grammar.node_kind_count()))
            .map(|id| {
                let name = shown(grammar, id);
                let known = shapes.iter().position(|shape| shape.0 == name);
                let code = known.unwrap_or_else(|| {
                    shapes.push(shape(name));
                    shapes.len() - 1
                });
                narrow(code)
            })
            .collect();
        Self { shapes, codes }
    }

    #[must_use]
    pub fn listed(&self) -> Vec<Shape> {
        self.shapes.clone()
    }

    fn named(&self, cursor: &TreeCursor<'_>) -> Named {
        let node = cursor.node();
        let code = self.codes.get(usize::from(node.kind_id())).copied();
        let field = cursor.field_id().map(|id| Chosen(id.get() - 1));
        Named::new(code.unwrap_or_default())
            .with(&field)
            .with(&node.is_extra())
            .with(&node.is_missing())
    }
}

struct Chosen(u16);

impl super::values::Value for Chosen {
    fn shape() -> Type {
        Type::Choice(Vec::new())
    }

    fn words(&self, _: &mut super::values::Texts) -> [u32; 2] {
        [u32::from(self.0), 0]
    }
}

fn tree_of(text: &str, grammar: &Grammar, shapes: &Shapes) -> Option<Tree<Named>> {
    let mut parser = Parser::new();
    parser.set_language(grammar).ok()?;
    let parsed = parser.parse(text, None)?;
    let mut cursor = parsed.walk();
    let root = shapes.named(&cursor);
    let mut made = Builder::new(root, 0..text.len(), text.len() / BYTES_PER_NODE + 1);
    if !cursor.goto_first_child() {
        return Some(made.finish());
    }
    loop {
        made.open(shapes.named(&cursor), cursor.node().byte_range());
        if cursor.goto_first_child() {
            continue;
        }
        made.close();
        while !cursor.goto_next_sibling() {
            if !cursor.goto_parent() || made.depth() == 0 {
                return Some(made.finish());
            }
            made.close();
        }
    }
}

pub fn read_with_errors(
    raw: &str,
    grammar: &Grammar,
    shapes: &Shapes,
) -> Result<Document<Named>, SyntaxError> {
    let source = Source::new(raw);
    let tree = tree_of(&source.text, grammar, shapes).ok_or_else(|| SyntaxError {
        at: 0,
        message: "The grammar was made for another release of tree-sitter".to_owned(),
    })?;
    Ok(Document { source, tree })
}

pub fn read(raw: &str, grammar: &Grammar, shapes: &Shapes) -> Result<Document<Named>, SyntaxError> {
    let read = read_with_errors(raw, grammar, shapes)?;
    let broken = read.tree.nodes.iter().find(|node| node.kind.is_broken());
    if let Some(at) = broken.map(|node| node.start) {
        let message = "The text from here on does not follow the grammar".to_owned();
        return Err(SyntaxError { at, message });
    }
    Ok(read)
}

#[macro_export]
macro_rules! tree_sitter {
    ($(#[$meta:meta])* $visible:vis $language:ident, $name:literal, $extensions:expr, $grammar:expr $(, before: $before:expr)? $(,)?) => {
        $(#[$meta])*
        $visible struct $language;

        impl $language {
            fn grammar() -> &'static ($crate::tree::tree_sitter::tree_sitter::Language, $crate::tree::tree_sitter::Shapes) {
                static GRAMMAR: ::std::sync::OnceLock<($crate::tree::tree_sitter::tree_sitter::Language, $crate::tree::tree_sitter::Shapes)> = ::std::sync::OnceLock::new();
                GRAMMAR.get_or_init(|| {
                    let grammar = $crate::tree::tree_sitter::tree_sitter::Language::from($grammar);
                    let shapes = $crate::tree::tree_sitter::Shapes::of(&grammar);
                    (grammar, shapes)
                })
            }
        }

        impl $crate::tree::Language for $language {
            const NAME: &'static str = $name;
            const EXTENSIONS: &'static [&'static str] = &$extensions;
            type Document = $crate::tree::Document<$crate::tree::Named>;

            fn kinds() -> ::std::vec::Vec<$crate::tree::Shape> {
                Self::grammar().1.listed()
            }

            fn read(raw: &str) -> ::std::result::Result<Self::Document, $crate::tree::SyntaxError> {
                $($before(raw)?;)?
                let (grammar, shapes) = Self::grammar();
                $crate::tree::tree_sitter::read(raw, grammar, shapes)
            }
        }
    };
}
