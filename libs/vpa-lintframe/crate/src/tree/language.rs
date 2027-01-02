use std::any::{Any, TypeId};
use std::collections::HashMap;
use std::ops::Range;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use super::kinds::{Kind, Shape};
use super::nodes::Tree;
use super::source::Source;
use super::written::{Edit, Written};
use crate::{File, Finding, Fix, Index, Lines, Place};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyntaxError {
    pub at: usize,
    pub message: String,
}

impl SyntaxError {
    #[must_use]
    pub fn place(&self, raw: &str) -> Place {
        let source = Source::new(raw);
        let at = source.text.floor_char_boundary(self.at);
        Lines::new(&source.text).place(at..at)
    }

    pub(super) fn finding(&self, file: &File) -> Finding {
        let place = self.place(&file.text);
        Finding {
            file: file.path.clone(),
            line: Some(place.line),
            column: Some(place.column),
            message: self.message.clone(),
            ..Finding::default()
        }
    }
}

pub trait Reading {
    type Kind: Kind;

    fn source(&self) -> &Source;

    fn tree(&self) -> &Tree<Self::Kind>;
}

#[derive(Debug)]
pub struct Document<K: Kind> {
    pub source: Source,
    pub tree: Tree<K>,
}

impl<K: Kind> Reading for Document<K> {
    type Kind = K;

    fn source(&self) -> &Source {
        &self.source
    }

    fn tree(&self) -> &Tree<K> {
        &self.tree
    }
}

pub trait Language: 'static {
    const NAME: &'static str;
    const EXTENSIONS: &'static [&'static str];
    type Document: Reading + Send + Sync + 'static;

    fn kinds() -> Vec<Shape>;

    fn read(raw: &str) -> Result<Self::Document, SyntaxError>;
}

#[derive(Debug)]
pub struct Read<D> {
    pub document: D,
    index: Index,
    written: OnceLock<Written>,
}

impl<D: Reading> Read<D> {
    #[must_use]
    pub fn place(&self, bytes: Range<usize>) -> Place {
        self.index.place(&self.document.source().text, bytes)
    }

    #[must_use]
    pub fn finding(&self, file: &File, bytes: Range<usize>, message: impl Into<String>) -> Finding {
        let place = self.place(bytes);
        Finding {
            file: file.path.clone(),
            line: Some(place.line),
            column: Some(place.column),
            length: Some(place.length),
            message: message.into(),
            fix: None,
        }
    }

    #[must_use]
    pub fn fix(&self, file: &File, Range { start, end }: Range<usize>, text: String) -> Fix {
        let written = self.written.get_or_init(|| Written::new(&file.text));
        let Edit { start, end, text } = written.edit(&Edit { start, end, text });
        file.fix(start..end, text)
    }
}

type Kept = Arc<dyn Any + Send + Sync>;

#[derive(Debug, Default)]
pub struct KeptReads(Mutex<HashMap<TypeId, Kept>>);

pub type ReadOf<L> = Arc<Result<Read<<L as Language>::Document>, SyntaxError>>;

impl KeptReads {
    fn of<L: Language>(&self, raw: &str) -> ReadOf<L> {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let read = Arc::clone(kept.entry(TypeId::of::<L>()).or_insert_with(|| {
            let read = L::read(raw).map(|document| Read {
                document,
                index: Index::default(),
                written: OnceLock::new(),
            });
            Arc::new(read)
        }));
        drop(kept);
        read.downcast().expect("a read is kept under its language")
    }
}

#[must_use]
pub fn reads_path(extensions: &[&str], path: &str) -> bool {
    extensions.iter().any(|extension| {
        path.strip_suffix(extension)
            .is_some_and(|rest| rest.ends_with('.'))
    })
}

impl File {
    #[must_use]
    pub fn read_as<L: Language>(&self) -> ReadOf<L> {
        self.reads.of::<L>(&self.text)
    }
}
