use std::ops::Range;

use super::kinds::{Given, Kind, Tag, write_own_text};
use super::values::{Texts, Value};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Named {
    code: u16,
    values: Vec<u32>,
    texts: Vec<(usize, String)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Code(pub u16);

impl Tag for Code {
    fn code(self) -> u16 {
        self.0
    }

    fn bit(self) -> u32 {
        0
    }
}

impl Named {
    #[must_use]
    pub const fn new(code: u16) -> Self {
        Self {
            code,
            values: Vec::new(),
            texts: Vec::new(),
        }
    }

    #[must_use]
    pub fn with(mut self, value: &impl Value) -> Self {
        let mut texts = Texts::new(0);
        let words = value.words(&mut texts);
        let made = texts.into_bytes();
        if !made.is_empty()
            && let Ok(text) = String::from_utf8(made)
        {
            self.texts.push((self.values.len(), text));
        }
        self.values.extend(words);
        self
    }
}

#[cfg(feature = "tree-sitter")]
impl Named {
    pub(super) fn is_broken(&self) -> bool {
        self.code == 0 || self.values.last_chunk::<2>() == Some(&[1, 0])
    }
}

impl Kind for Named {
    type Tag = Code;

    fn tag(&self) -> Code {
        Code(self.code)
    }

    fn own_text(&self, _: Range<usize>) -> Option<Range<usize>> {
        None
    }

    fn write(&self, given: Given<'_>, texts: &mut Texts, words: &mut Vec<u32>) {
        write_own_text(self, given, texts, words);
        let first = words.len();
        words.extend_from_slice(&self.values);
        for (at, text) in &self.texts {
            words[first + at..][..2].copy_from_slice(&texts.add(text));
        }
    }
}
