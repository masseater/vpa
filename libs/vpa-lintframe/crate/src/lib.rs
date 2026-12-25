use std::ops::Range;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

#[cfg(feature = "telemetry")]
pub mod telemetry;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[doc(hidden)]
pub mod __private {
    pub use napi;
    pub use napi_derive;
}

#[derive(Debug, Deserialize)]
pub struct File {
    pub path: String,
    pub text: String,
}

#[derive(Debug, Deserialize)]
pub struct Input<Read> {
    pub root: String,
    pub files: Vec<File>,
    pub read: Read,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Fix {
    range: [usize; 2],
    text: String,
}

impl Fix {
    #[must_use]
    pub fn new(source: &str, bytes: Range<usize>, text: impl Into<String>) -> Self {
        let unmarked = source.strip_prefix('\u{feff}').unwrap_or(source);
        let mark = source.len() - unmarked.len();
        let units = |offset: usize| {
            unmarked[..offset.saturating_sub(mark)]
                .encode_utf16()
                .count()
        };
        Self {
            range: [units(bytes.start), units(bytes.end)],
            text: text.into(),
        }
    }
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

pub struct Context<'input, Read> {
    input: &'input Input<Read>,
    options: &'input serde_json::Value,
    findings: Vec<Finding>,
}

impl<Read> Context<'_, Read> {
    #[must_use]
    pub fn root(&self) -> &str {
        &self.input.root
    }

    #[must_use]
    pub fn files(&self) -> &[File] {
        &self.input.files
    }

    #[must_use]
    pub const fn read(&self) -> &Read {
        &self.input.read
    }

    #[must_use]
    pub const fn options(&self) -> &serde_json::Value {
        self.options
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

    fn check(&self, context: &mut Context<'_, Self::Read>);
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    name: &'static str,
    description: &'static str,
    reads_other_files: bool,
}

impl Meta {
    #[must_use]
    pub const fn of<R: Rule>() -> Self {
        Self {
            name: R::NAME,
            description: R::DESCRIPTION,
            reads_other_files: R::READS_OTHER_FILES,
        }
    }
}

#[must_use]
pub fn describe(rules: &[Meta]) -> String {
    serde_json::to_string(rules).unwrap_or_default()
}

pub fn run<R: Rule>(rule: &R, input: &[u8], options: &str) -> Result<String, String> {
    let input: Input<R::Read> = serde_json::from_slice(input)
        .map_err(|error| format!("{} could not read its input: {error}", R::NAME))?;
    let options: serde_json::Value = serde_json::from_str(options)
        .map_err(|error| format!("{} could not read its options: {error}", R::NAME))?;
    let mut context = Context {
        input: &input,
        options: &options,
        findings: Vec::new(),
    };
    rule.check(&mut context);
    serde_json::to_string(&context.findings).map_err(|error| error.to_string())
}

#[macro_export]
macro_rules! plugin {
    ($($rule:ident),+ $(,)?) => {
        #[allow(unsafe_code)]
        mod __vpa_lintframe_plugin {
            use super::*;
            use $crate::__private::napi;

            #[$crate::__private::napi_derive::napi]
            pub fn vpa_lintframe_version() -> String {
                $crate::VERSION.to_owned()
            }

            #[$crate::__private::napi_derive::napi]
            pub fn rules() -> String {
                $crate::describe(&[$($crate::Meta::of::<$rule>()),+])
            }

            #[$crate::__private::napi_derive::napi]
            pub fn check(
                name: String,
                input: napi::bindgen_prelude::Buffer,
                options: String,
            ) -> napi::Result<String> {
                $(
                    if name == <$rule as $crate::Rule>::NAME {
                        return $crate::run(&$rule, &input, &options).map_err(napi::Error::from_reason);
                    }
                )+
                Err(napi::Error::from_reason(format!("no rule {name}")))
            }
        }
    };
}
