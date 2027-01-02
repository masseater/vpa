mod bytes;
mod depth;
mod document;
mod parser;
mod scanner;
#[cfg(test)]
mod tests;

pub use bytes::BYTE_ORDER_MARK;
pub use depth::{MAX_DEPTH, TOO_DEEP};
pub use document::{Yaml, read};
pub use parser::{Event, Parser, Properties};
pub use scanner::{Mark, Scan, ScanError};

pub use bumpalo::Bump;

pub use crate::languages::data::Style;
