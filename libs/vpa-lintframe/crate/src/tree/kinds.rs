use std::fmt::Debug;
use std::marker::PhantomData;
use std::ops::Range;

use serde::Serialize;

use super::values::{Texts, Type};

pub const MOST_IN_A_SET: usize = 32;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Shape(pub String, pub Vec<(String, Type)>);

impl Shape {
    #[must_use]
    pub fn new<const N: usize>(name: impl Into<String>, values: [(&str, Type); N]) -> Self {
        let values = values.map(|(name, value)| (name.to_owned(), value));
        Self(name.into(), values.into())
    }
}

pub struct Given<'tree> {
    pub range: Range<usize>,
    pub parsed: Option<&'tree str>,
}

pub trait Tag: Copy + Debug + Eq {
    fn code(self) -> u16;

    fn bit(self) -> u32;
}

pub trait InSets: Tag {}

pub trait Kind {
    type Tag: Tag;

    fn tag(&self) -> Self::Tag;

    fn own_text(&self, range: Range<usize>) -> Option<Range<usize>>;

    fn write(&self, given: Given<'_>, texts: &mut Texts, words: &mut Vec<u32>);
}

pub trait Shaped: Kind {
    fn shapes() -> Vec<Shape>;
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
    #[doc(hidden)]
    #[must_use]
    pub const fn from_bits(bits: u32) -> Self {
        Self(bits, PhantomData)
    }

    #[must_use]
    pub const fn meets(self, other: Self) -> bool {
        self.0 & other.0 != 0
    }

    #[must_use]
    pub const fn or(self, other: Self) -> Self {
        Self::from_bits(self.0 | other.0)
    }
}

impl<T: Tag> Kinds<T> {
    pub(super) fn and(self, tag: T) -> Self {
        Self::from_bits(self.0 | tag.bit())
    }

    #[must_use]
    pub fn has(self, tag: T) -> bool {
        self.0 & tag.bit() != 0
    }
}

impl<T: InSets> From<T> for Kinds<T> {
    fn from(tag: T) -> Self {
        Self::default().and(tag)
    }
}

impl<T: InSets, const N: usize> From<[T; N]> for Kinds<T> {
    fn from(tags: [T; N]) -> Self {
        tags.into_iter().fold(Self::default(), Self::and)
    }
}

#[macro_export]
macro_rules! kinds {
    (
        $(#[$meta:meta])*
        $visible:vis enum $kind:ident, $tag:ident {
            $($name:ident $({ $($field:ident: $value:ty),+ $(,)? })? $(as $own:expr)?),+ $(,)?
        }
    ) => {
        $(#[$meta])*
        #[derive(Debug, Clone, PartialEq, Eq)]
        $visible enum $kind {
            $($name $({ $($field: $value),+ })?),+
        }

        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        #[repr(u16)]
        $visible enum $tag {
            $($name),+
        }

        const _: () = ::std::assert!(
            [$($tag::$name),+].len() <= $crate::tree::MOST_IN_A_SET,
            "kinds! takes up to 32 kinds: read a language with more of them into Named"
        );

        impl $tag {
            #[must_use]
            $visible const fn set<const N: usize>(tags: [Self; N]) -> $crate::tree::Kinds<Self> {
                let mut bits = 0;
                let mut at = 0;
                while at < N {
                    bits |= 1 << tags[at] as u32;
                    at += 1;
                }
                $crate::tree::Kinds::from_bits(bits)
            }
        }

        impl $crate::tree::Tag for $tag {
            fn code(self) -> u16 {
                self as u16
            }

            fn bit(self) -> u32 {
                1 << self as u32
            }
        }

        impl $crate::tree::InSets for $tag {}

        impl $crate::tree::Kind for $kind {
            type Tag = $tag;

            fn tag(&self) -> $tag {
                match self {
                    $(Self::$name $({ $($field: _),+ })? => $tag::$name),+
                }
            }

            fn own_text(&self, range: ::std::ops::Range<usize>) -> ::std::option::Option<::std::ops::Range<usize>> {
                match self.tag() {
                    $($(
                        $tag::$name => {
                            let own: fn(&Self, ::std::ops::Range<usize>) -> ::std::ops::Range<usize> = $own;
                            ::std::option::Option::Some(own(self, range))
                        }
                    )?)+
                    #[allow(unreachable_patterns)]
                    _ => ::std::option::Option::None,
                }
            }

            fn write(
                &self,
                given: $crate::tree::Given<'_>,
                texts: &mut $crate::tree::Texts,
                words: &mut ::std::vec::Vec<u32>,
            ) {
                $crate::tree::write_own_text(self, given, texts, words);
                match self {
                    $(Self::$name $({ $($field),+ })? => {
                        $($(words.extend($crate::tree::Value::words($field, texts));)+)?
                    }),+
                }
            }
        }

        impl $crate::tree::Shaped for $kind {
            fn shapes() -> ::std::vec::Vec<$crate::tree::Shape> {
                ::std::vec![
                    $($crate::tree::Shape(
                        $crate::tree::camel_case(::std::stringify!($name)),
                        ::std::vec![
                            $($crate::kinds!(@own $own),)?
                            $($((
                                $crate::tree::camel_case(::std::stringify!($field)),
                                <$value as $crate::tree::Value>::shape(),
                            )),+)?
                        ],
                    )),+
                ]
            }
        }
    };
    (@own $own:expr) => {
        ($crate::tree::OWN_TEXT.to_owned(), $crate::tree::Type::Text)
    };
}

pub const OWN_TEXT: &str = "value";

#[doc(hidden)]
pub fn write_own_text<K: Kind>(
    kind: &K,
    Given { range, parsed }: Given<'_>,
    texts: &mut Texts,
    words: &mut Vec<u32>,
) {
    if let Some(own) = kind.own_text(range) {
        words.extend(parsed.map_or_else(
            || [own.start as u32, own.len() as u32],
            |text| texts.add(text),
        ));
    }
}

#[must_use]
pub const fn whole<K>(_: &K, range: Range<usize>) -> Range<usize> {
    range
}
