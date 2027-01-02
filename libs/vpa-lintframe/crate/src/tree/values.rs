use crate::narrow::narrow;
use std::ops::Range;

use serde::Serialize;

pub const ABSENT: [u32; 2] = [u32::MAX; 2];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Type {
    Number,
    Flag,
    Text,
    Node,
    Optional(Box<Self>),
    #[serde(untagged)]
    Choice(Vec<String>),
}

#[derive(Debug)]
pub struct Texts {
    source_length: usize,
    made: Vec<u8>,
}

impl Texts {
    pub(super) const fn new(source_length: usize) -> Self {
        Self {
            source_length,
            made: Vec::new(),
        }
    }

    pub(super) fn into_bytes(self) -> Vec<u8> {
        self.made
    }

    pub fn add(&mut self, text: &str) -> [u32; 2] {
        let start = self.source_length + self.made.len();
        self.made.extend_from_slice(text.as_bytes());
        [narrow(start), narrow(text.len())]
    }
}

const LOW_HALF: u64 = 0xffff_ffff;
const HIGH_HALF: f64 = 4_294_967_296.0;

pub trait Value {
    fn shape() -> Type;

    fn words(&self, texts: &mut Texts) -> [u32; 2];
}

macro_rules! numbers {
    ($($number:ty),*) => {
        $(impl Value for $number {
            fn shape() -> Type {
                Type::Number
            }

            fn words(&self, _: &mut Texts) -> [u32; 2] {
                number_words(f64::from(*self))
            }
        })*
    };
}

const fn halves(bits: u64) -> [u32; 2] {
    [(bits & LOW_HALF) as u32, (bits >> u32::BITS) as u32]
}

const fn number_words(number: f64) -> [u32; 2] {
    halves(number.to_bits())
}

numbers!(u8, u16, u32, i32);

impl Value for u64 {
    fn shape() -> Type {
        Type::Number
    }

    fn words(&self, _: &mut Texts) -> [u32; 2] {
        let [low, high] = halves(*self);
        number_words(f64::from(high).mul_add(HIGH_HALF, f64::from(low)))
    }
}

impl Value for f64 {
    fn shape() -> Type {
        Type::Number
    }

    fn words(&self, _: &mut Texts) -> [u32; 2] {
        number_words(*self)
    }
}

impl Value for bool {
    fn shape() -> Type {
        Type::Flag
    }

    fn words(&self, _: &mut Texts) -> [u32; 2] {
        [u32::from(*self), 0]
    }
}

impl Value for String {
    fn shape() -> Type {
        Type::Text
    }

    fn words(&self, texts: &mut Texts) -> [u32; 2] {
        texts.add(self)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

impl From<Range<usize>> for Span {
    fn from(Range { start, end }: Range<usize>) -> Self {
        Self { start, end }
    }
}

impl Value for Span {
    fn shape() -> Type {
        Type::Text
    }

    fn words(&self, _: &mut Texts) -> [u32; 2] {
        [narrow(self.start), narrow(self.end - self.start)]
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct NodeId(pub u32);

impl Value for NodeId {
    fn shape() -> Type {
        Type::Node
    }

    fn words(&self, _: &mut Texts) -> [u32; 2] {
        [self.0, 0]
    }
}

impl<V: Value> Value for Option<V> {
    fn shape() -> Type {
        Type::Optional(Box::new(V::shape()))
    }

    fn words(&self, texts: &mut Texts) -> [u32; 2] {
        self.as_ref().map_or(ABSENT, |value| value.words(texts))
    }
}

#[must_use]
pub fn camel_case(name: &str) -> String {
    let mut made = String::with_capacity(name.len());
    let mut raised = false;
    for character in name.trim_start_matches("r#").chars() {
        if character == '_' {
            raised = true;
        } else if made.is_empty() {
            made.extend(character.to_lowercase());
        } else if raised {
            made.extend(character.to_uppercase());
            raised = false;
        } else {
            made.push(character);
        }
    }
    made
}

#[macro_export]
macro_rules! choices {
    ($(#[$meta:meta])* $visible:vis enum $name:ident { $($choice:ident),+ $(,)? }) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        $visible enum $name {
            $($choice),+
        }

        impl $crate::tree::Value for $name {
            fn shape() -> $crate::tree::Type {
                $crate::tree::Type::Choice(::std::vec![
                    $($crate::tree::camel_case(::std::stringify!($choice))),+
                ])
            }

            fn words(&self, _: &mut $crate::tree::Texts) -> [u32; 2] {
                [*self as u32, 0]
            }
        }
    };
}
