use std::any::Any;
use std::borrow::Cow;
use std::collections::BTreeMap;
use std::ops::Range;
use std::sync::OnceLock;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tracing::info_span;

mod answer;
mod options;
mod spans;

pub use options::Options;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

const BLOCK: usize = 64;

#[doc(hidden)]
pub mod __private {
    pub use napi;
    pub use napi_derive;

    pub use crate::answer::{answer, misfits};
    pub use crate::spans::{record, take};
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

#[derive(Debug, Deserialize)]
pub struct File {
    pub path: String,
    pub text: String,
    #[serde(skip)]
    blocks: OnceLock<Vec<usize>>,
}

impl File {
    #[must_use]
    pub fn fix(&self, bytes: Range<usize>, text: impl Into<String>) -> Fix {
        Fix {
            range: [self.units_before(bytes.start), self.units_before(bytes.end)],
            text: text.into(),
        }
    }

    fn units_before(&self, offset: usize) -> usize {
        let before = &self.text[..offset];
        let block = offset / BLOCK;
        let blocks = self.blocks.get_or_init(|| units_before_blocks(&self.text));
        blocks[block] + utf16_units(&before.as_bytes()[block * BLOCK..])
            - usize::from(before.starts_with('\u{feff}'))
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
    range: [usize; 2],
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

pub struct Context<'input, Read> {
    input: &'input Input<Read>,
    options: &'input dyn Any,
    findings: Vec<Finding>,
}

impl<'input, Read> Context<'input, Read> {
    #[must_use]
    pub fn root(&self) -> &'input str {
        &self.input.root
    }

    #[must_use]
    pub fn files(&self) -> &'input [File] {
        &self.input.files
    }

    #[must_use]
    pub const fn read(&self) -> &'input Read {
        &self.input.read
    }

    #[must_use]
    pub fn options<Given: 'static>(&self) -> &'input Given {
        self.options
            .downcast_ref()
            .expect("the rule reads its options as the type that its OPTIONS declare")
    }

    pub fn report(&mut self, finding: Finding) {
        self.findings.push(finding);
    }
}

pub trait Rule {
    type Read: DeserializeOwned;
    const NAME: &'static str;
    const DESCRIPTION: &'static str;
    const READS_OTHER_FILES: bool = false;
    const OPTIONS: Options = Options::NONE;

    fn check(&self, context: &mut Context<'_, Self::Read>);
}

#[derive(Debug)]
pub struct Meta {
    pub name: Cow<'static, str>,
    pub description: Cow<'static, str>,
    pub reads_other_files: bool,
    pub options: Options,
}

impl Meta {
    #[must_use]
    pub const fn of<R: Rule>() -> Self {
        Self {
            name: Cow::Borrowed(R::NAME),
            description: Cow::Borrowed(R::DESCRIPTION),
            reads_other_files: R::READS_OTHER_FILES,
            options: R::OPTIONS,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Described<'meta> {
    name: &'meta str,
    description: &'meta str,
    reads_other_files: bool,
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
    let _entered = info_span!("vpa-lintframe.rule", "vpa-lintframe.rule.name" = R::NAME).entered();
    let options = R::OPTIONS
        .read(options)
        .map_err(|misfits| format!("{} does not take these options: {misfits:?}", R::NAME))?;
    let mut context = Context {
        input,
        options: &*options,
        findings: Vec::new(),
    };
    rule.check(&mut context);
    Ok(context.findings)
}

#[macro_export]
macro_rules! addon {
    () => {
        #[allow(unsafe_code)]
        mod __vpa_lintframe_addon {
            use $crate::__private::napi;

            #[$crate::__private::napi_derive::napi]
            pub fn vpa_lintframe_version() -> String {
                $crate::VERSION.to_owned()
            }

            #[$crate::__private::napi_derive::napi]
            pub fn record_spans() -> napi::Result<()> {
                $crate::__private::record().map_err(napi::Error::from_reason)
            }

            #[$crate::__private::napi_derive::napi]
            pub fn take_spans() -> napi::Result<String> {
                $crate::__private::take().map_err(napi::Error::from_reason)
            }
        }
    };
}

#[macro_export]
macro_rules! plugin {
    (rules: $rules:expr, check: $check:expr $(,)?) => {
        $crate::addon!();

        #[allow(unsafe_code)]
        mod __vpa_lintframe_plugin {
            use super::*;
            use $crate::__private::napi;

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
        ) -> ::std::result::Result<$crate::Found, ::std::string::String> {
            let findings = calls
                .iter()
                .map(|call| match call.name.as_str() {
                    <$first as $crate::Rule>::NAME => $crate::run(&$first, input, &call.options),
                    $(<$rule as $crate::Rule>::NAME => $crate::run(&$rule, input, &call.options),)*
                    name => Err(::std::format!("no rule {name}")),
                })
                .collect::<::std::result::Result<_, _>>()?;
            Ok($crate::Found {
                findings,
                ..::std::default::Default::default()
            })
        }

        $crate::plugin!(rules: __vpa_lintframe_rules, check: __vpa_lintframe_check);
    };
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::{Context, File, Meta, Rule, units_before_blocks};

    struct Quiet;

    impl Rule for Quiet {
        type Read = Value;
        const NAME: &'static str = "quiet";
        const DESCRIPTION: &'static str = "Finds nothing";

        fn check(&self, _: &mut Context<'_, Self::Read>) {}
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
                assert_eq!(
                    made.fix(offset..text.len(), "").range,
                    [slow_units(&text, offset), slow_units(&text, text.len())],
                    "at {offset} of {text:?}"
                );
            }
        }
    }

    #[test]
    fn the_units_of_a_text_are_counted_once() {
        let made = file("one!");
        assert!(made.blocks.get().is_none());
        let first = made.fix(3..4, ".");
        assert_eq!(made.blocks.get(), Some(&units_before_blocks("one!")));
        assert_eq!(made.fix(3..4, "."), first);
    }

    #[test]
    fn a_rule_is_described_by_its_constants() {
        assert_eq!(
            super::describe(&[Meta::of::<Quiet>()]).as_deref(),
            Ok(
                r#"[{"name":"quiet","description":"Finds nothing","readsOtherFiles":false,"options":[]}]"#
            )
        );
    }
}
