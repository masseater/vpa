mod kinds;
mod language;
mod meaning;
mod named;
mod nodes;
mod rule;
mod source;
mod transfer;
mod values;
mod written;

#[cfg(test)]
mod tests;

#[doc(hidden)]
pub mod addon;
#[cfg(feature = "tree-sitter")]
pub mod tree_sitter;

pub(crate) use language::KeptReads;

pub use kinds::{
    Given, InSets, Kind, Kinds, MOST_IN_A_SET, OWN_TEXT, Shape, Shaped, Tag, whole, write_own_text,
};
pub use language::{Document, Language, Read, ReadOf, Reading, SyntaxError};
pub use meaning::{Change, Meaning, refused};
pub use named::{Code, Named};
pub use nodes::{Builder, Node, Tree};
pub use rule::{TreeContext, TreeRule};
pub use source::{Source, normalized};
pub use transfer::encode;
pub use values::{NodeId, Span, Texts, Type, Value, camel_case};
pub use written::{Edit, Written};
