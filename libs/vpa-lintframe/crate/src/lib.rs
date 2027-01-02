use std::borrow::Cow;
use std::collections::BTreeMap;
use std::ops::Range;
use std::sync::OnceLock;

use memchr::memchr_iter;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

mod answer;
mod narrow;
mod options;

#[cfg(feature = "digests")]
pub mod digests;
#[cfg(any(feature = "json", feature = "markdown", feature = "yaml"))]
pub mod languages;
#[cfg(feature = "telemetry")]
pub mod telemetry;
#[cfg(feature = "tree")]
pub mod tree;

pub use options::Options;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

const BLOCK: usize = 64;

#[doc(hidden)]
pub mod __private {
    pub use napi;
    pub use napi_derive;

    pub use crate::answer::{answer, misfits};
}

fn utf16_units(block: &[u8]) -> usize {
    let units: u8 = block
        .iter()
        .map(|&byte| u8::from(byte & 0xC0 != 0x80) + u8::from(byte >= 0xF0))
        .sum();
    usize::from(units)
}

fn units_before_blocks(text: &str) -> Vec<usize> {
    let mut units = vec![0];
    let mut before = 0;
    for block in text.as_bytes().chunks(BLOCK) {
        before += utf16_units(block);
        units.push(before);
    }
    units
}

fn line_starts(text: &str) -> Vec<usize> {
    std::iter::once(0)
        .chain(memchr_iter(b'\n', text.as_bytes()).map(|at| at + 1))
        .collect()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Place {
    pub line: u32,
    pub column: u32,
    pub length: u32,
}

#[derive(Debug, Default)]
struct Index {
    blocks: OnceLock<Vec<usize>>,
    line_starts: OnceLock<Vec<usize>>,
}

impl Index {
    fn units_before(&self, text: &str, offset: usize) -> usize {
        let before = &text[..offset];
        let block = offset / BLOCK;
        let blocks = self.blocks.get_or_init(|| units_before_blocks(text));
        blocks[block] + utf16_units(&before.as_bytes()[block * BLOCK..])
            - usize::from(before.starts_with('\u{feff}'))
    }

    fn place(&self, text: &str, bytes: Range<usize>) -> Place {
        let starts = self.line_starts.get_or_init(|| line_starts(text));
        let line = starts.partition_point(|&start| start <= bytes.start);
        let line_end = starts.get(line).map_or(text.len(), |next| next - 1);
        let start = self.units_before(text, bytes.start);
        let end = self.units_before(text, bytes.end.min(line_end).max(bytes.start));
        Place {
            line: narrow::narrow(line),
            column: narrow::narrow(start - self.units_before(text, starts[line - 1]) + 1),
            length: narrow::narrow(end - start),
        }
    }
}

#[derive(Debug)]
pub struct Lines<'text> {
    text: &'text str,
    index: Index,
}

impl<'text> Lines<'text> {
    #[must_use]
    pub fn new(text: &'text str) -> Self {
        Self {
            text,
            index: Index::default(),
        }
    }

    #[must_use]
    pub fn place(&self, bytes: Range<usize>) -> Place {
        self.index.place(self.text, bytes)
    }
}

#[derive(Debug, Deserialize)]
pub struct File {
    pub path: String,
    pub text: String,
    #[serde(skip)]
    index: Index,
    #[cfg(feature = "tree")]
    #[serde(skip)]
    reads: tree::KeptReads,
}

impl File {
    #[must_use]
    pub fn place(&self, bytes: Range<usize>) -> Place {
        self.index.place(&self.text, bytes)
    }

    #[must_use]
    pub fn finding(&self, bytes: Range<usize>, message: impl Into<String>) -> Finding {
        let place = self.place(bytes);
        Finding {
            file: self.path.clone(),
            line: Some(place.line),
            column: Some(place.column),
            length: Some(place.length),
            message: message.into(),
            fix: None,
        }
    }

    #[must_use]
    pub fn fix(&self, bytes: Range<usize>, text: impl Into<String>) -> Fix {
        Fix {
            start: self.index.units_before(&self.text, bytes.start),
            end: self.index.units_before(&self.text, bytes.end),
            text: text.into(),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct Input<Read> {
    pub root: String,
    pub files: Vec<File>,
    pub read: Read,
}

#[derive(Debug, Deserialize)]
pub struct Call {
    pub name: String,
    pub options: serde_json::Value,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Fix {
    start: usize,
    end: usize,
    text: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Finding {
    pub file: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub length: Option<u32>,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<Fix>,
}

#[derive(Debug, Default, Serialize)]
pub struct Found {
    pub findings: Vec<Vec<Finding>>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub reads: BTreeMap<String, Vec<String>>,
}

impl From<Vec<Vec<Finding>>> for Found {
    fn from(findings: Vec<Vec<Finding>>) -> Self {
        Self {
            findings,
            reads: BTreeMap::new(),
        }
    }
}

pub struct Context<'input, R: Rule + ?Sized> {
    input: &'input Input<R::Read>,
    options: R::Options,
    findings: Vec<Finding>,
}

impl<'input, R: Rule + ?Sized> Context<'input, R> {
    #[must_use]
    pub fn root(&self) -> &'input str {
        &self.input.root
    }

    #[must_use]
    pub fn files(&self) -> &'input [File] {
        &self.input.files
    }

    #[must_use]
    pub const fn read(&self) -> &'input R::Read {
        &self.input.read
    }

    #[must_use]
    pub const fn options(&self) -> &R::Options {
        &self.options
    }

    pub fn report(&mut self, finding: Finding) {
        self.findings.push(finding);
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Refused {
    pub message: String,
}

impl Refused {
    #[must_use]
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct NoOptions {}

pub trait Rule {
    type Read: DeserializeOwned;
    type Options: DeserializeOwned;
    const NAME: &'static str;
    const DESCRIPTION: &'static str;
    const READS_OTHER_FILES: bool = false;
    const EXTENSIONS: &'static [&'static str] = &[];

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused>;
}

#[derive(Debug)]
pub struct Meta {
    pub name: Cow<'static, str>,
    pub description: Cow<'static, str>,
    pub reads_other_files: bool,
    pub extensions: &'static [&'static str],
    pub options: Options,
}

impl Meta {
    #[must_use]
    pub const fn of<R: Rule>() -> Self {
        Self {
            name: Cow::Borrowed(R::NAME),
            description: Cow::Borrowed(R::DESCRIPTION),
            reads_other_files: R::READS_OTHER_FILES,
            extensions: R::EXTENSIONS,
            options: Options::of::<R::Options>(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Described<'meta> {
    name: &'meta str,
    description: &'meta str,
    reads_other_files: bool,
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    extensions: &'static [&'static str],
    options: &'static [&'static str],
}

fn described(meta: &Meta) -> Result<Described<'_>, String> {
    let options = meta.options.names().ok_or_else(|| {
        format!(
            "{} declares options that are not a struct with a field for each name",
            meta.name
        )
    })?;
    Ok(Described {
        name: &meta.name,
        description: &meta.description,
        reads_other_files: meta.reads_other_files,
        extensions: meta.extensions,
        options,
    })
}

#[doc(hidden)]
pub fn describe(rules: &[Meta]) -> Result<String, String> {
    let rules = rules.iter().map(described).collect::<Result<Vec<_>, _>>()?;
    serde_json::to_string(&rules).map_err(|error| error.to_string())
}

pub fn run<R: Rule>(
    rule: &R,
    input: &Input<R::Read>,
    options: &serde_json::Value,
) -> Result<Vec<Finding>, String> {
    let options = options::read(options)
        .map_err(|misfits| format!("{} does not take these options: {misfits:?}", R::NAME))?;
    let mut context = Context::<R> {
        input,
        options,
        findings: Vec::new(),
    };
    rule.check(&mut context)
        .map_err(|refused| refused.message)?;
    Ok(context.findings)
}

#[macro_export]
macro_rules! plugin {
    (rules: $rules:expr, check: $check:expr $(,)?) => {
        #[expect(
            unsafe_code,
            reason = "napi writes the functions that Node.js calls as unsafe code"
        )]
        mod __vpa_lintframe_plugin {
            use super::*;
            use $crate::__private::napi;

            #[$crate::__private::napi_derive::napi]
            pub fn vpa_lintframe_version() -> String {
                $crate::VERSION.to_owned()
            }

            #[$crate::__private::napi_derive::napi]
            pub fn rules() -> napi::Result<String> {
                $crate::describe(&$rules()).map_err(napi::Error::from_reason)
            }

            #[$crate::__private::napi_derive::napi]
            pub fn misfits(rule: String, options: String) -> napi::Result<String> {
                $crate::__private::misfits(&$rules(), &rule, &options)
                    .map_err(napi::Error::from_reason)
            }

            #[$crate::__private::napi_derive::napi]
            pub fn check(
                input: napi::bindgen_prelude::Buffer,
                rules: String,
            ) -> napi::Result<String> {
                $crate::__private::answer(&input, &rules, $check).map_err(napi::Error::from_reason)
            }
        }
    };
    ($first:ident $(, $rule:ident)* $(,)?) => {
        fn __vpa_lintframe_rules() -> ::std::vec::Vec<$crate::Meta> {
            ::std::vec![$crate::Meta::of::<$first>() $(, $crate::Meta::of::<$rule>())*]
        }

        fn __vpa_lintframe_check(
            input: &$crate::Input<<$first as $crate::Rule>::Read>,
            calls: &[$crate::Call],
        ) -> ::std::result::Result<::std::vec::Vec<::std::vec::Vec<$crate::Finding>>, ::std::string::String> {
            calls
                .iter()
                .map(|call| match call.name.as_str() {
                    <$first as $crate::Rule>::NAME => $crate::run(&$first, input, &call.options),
                    $(<$rule as $crate::Rule>::NAME => $crate::run(&$rule, input, &call.options),)*
                    name => Err(::std::format!("no rule {name}")),
                })
                .collect()
        }

        $crate::plugin!(rules: __vpa_lintframe_rules, check: __vpa_lintframe_check);
    };
}

#[cfg(test)]
mod tests {
    use std::ops::Range;

    use serde::Deserialize;
    use serde_json::{Value, json};

    use super::{
        BLOCK, Context, File, Input, Lines, Meta, Place, Refused, Rule, units_before_blocks,
    };

    #[derive(Deserialize)]
    struct Marks {
        _mark: Option<String>,
    }

    struct Quiet;

    impl Rule for Quiet {
        type Read = Value;
        type Options = Marks;
        const NAME: &'static str = "quiet";
        const DESCRIPTION: &'static str = "Finds nothing";

        fn check(&self, _: &mut Context<'_, Self>) -> Result<(), Refused> {
            Ok(())
        }
    }

    fn file(text: &str) -> File {
        serde_json::from_value(json!({ "path": "a.md", "text": text })).expect("a file")
    }

    fn slow_units(text: &str, offset: usize) -> usize {
        let unmarked = text.strip_prefix('\u{feff}').unwrap_or(text);
        let mark = text.len() - unmarked.len();
        unmarked[..offset.saturating_sub(mark)]
            .encode_utf16()
            .count()
    }

    #[test]
    fn a_fix_counts_utf16_units_without_the_byte_order_mark() {
        let word = "a é漢😀\r\n";
        for text in [
            String::new(),
            word.to_owned(),
            word.repeat(40),
            format!("\u{feff}{}", word.repeat(40)),
            "x".repeat(256),
            "😀".repeat(64),
        ] {
            let made = file(&text);
            for offset in (0..=text.len()).filter(|&offset| text.is_char_boundary(offset)) {
                let fix = made.fix(offset..text.len(), "");
                assert_eq!(
                    (fix.start, fix.end),
                    (slow_units(&text, offset), slow_units(&text, text.len())),
                    "at {offset} of {text:?}"
                );
            }
        }
    }

    #[test]
    fn the_units_of_a_text_are_counted_once() {
        let made = file("one!");
        assert!(made.index.blocks.get().is_none());
        let first = made.fix(3..4, ".");
        assert_eq!(made.index.blocks.get(), Some(&units_before_blocks("one!")));
        assert_eq!(made.fix(3..4, "."), first);
    }

    fn counted_place(text: &str, bytes: Range<usize>) -> Place {
        let units = |part: &str| {
            part.trim_start_matches('\u{feff}')
                .encode_utf16()
                .count()
                .try_into()
                .expect("a short text")
        };
        let before: Vec<&str> = text[..bytes.start].split('\n').collect();
        let shown = text[bytes].split('\n').next().unwrap_or_default();
        Place {
            line: before.len().try_into().expect("a short text"),
            column: units(before[before.len() - 1]) + 1,
            length: units(shown),
        }
    }

    fn texts_of(characters: &[char], longest: usize) -> Vec<String> {
        let mut texts = vec![String::new()];
        let mut last = texts.clone();
        for _ in 0..longest {
            last = last
                .iter()
                .flat_map(|text| characters.iter().map(move |next| format!("{text}{next}")))
                .collect();
            texts.extend_from_slice(&last);
        }
        texts
    }

    #[test]
    fn every_range_of_every_short_text_has_the_place_that_counting_gives() {
        for mark in ["", "\u{feff}"] {
            for padding in [
                String::new(),
                "x".repeat(BLOCK - 2),
                "é\n".repeat(BLOCK),
                "あ".repeat(BLOCK),
            ] {
                for text in texts_of(&['a', '\n', '\r', 'é', 'あ', '😀'], 4) {
                    let text = format!("{mark}{padding}{text}");
                    let lines = Lines::new(&text);
                    let ends: Vec<usize> = (0..=text.len())
                        .rev()
                        .filter(|&at| text.is_char_boundary(at))
                        .take(6)
                        .collect();
                    for &start in &ends {
                        for &end in ends.iter().filter(|&&end| end >= start) {
                            assert_eq!(
                                lines.place(start..end),
                                counted_place(&text, start..end),
                                "{start}..{end} of {text:?}"
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn a_finding_takes_the_file_and_the_place_of_its_range() {
        let made: Input<Value> = serde_json::from_value(json!({
            "root": "/r",
            "files": [{ "path": "0.md", "text": "\u{feff}one\r\n😀 TODO\r\n" }],
            "read": null,
        }))
        .expect("the input");
        let at = made.files[0].text.find("TODO").expect("the word");
        let found = made.files[0].finding(at..at + 4, "TODO is left");
        assert_eq!(
            json!(found),
            json!({ "file": "0.md", "line": 2, "column": 4, "length": 4, "message": "TODO is left" })
        );
    }

    #[test]
    fn a_rule_is_described_by_its_constants() {
        assert_eq!(
            super::describe(&[Meta::of::<Quiet>()]).as_deref(),
            Ok(
                r#"[{"name":"quiet","description":"Finds nothing","readsOtherFiles":false,"options":["_mark"]}]"#
            )
        );
    }
}
