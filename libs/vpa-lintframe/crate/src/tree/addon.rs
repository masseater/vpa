use std::io::ErrorKind;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;

use napi::bindgen_prelude::Buffer;
use napi_derive::napi;
use rayon::prelude::*;
use serde::Serialize;

use super::kinds::Shape;
use super::language::{Language, Reading, SyntaxError};
use super::transfer::encode;
use super::written::{Edit, Written};
use crate::Index;

#[napi(object)]
#[derive(Debug)]
pub struct Problem {
    pub line: u32,
    pub column: u32,
    pub message: String,
}

#[napi(object)]
pub struct TreeFile {
    pub path: String,
    pub text: Option<String>,
    pub tree: Option<Buffer>,
    pub problem: Option<Problem>,
}

#[napi(object)]
#[derive(Debug)]
pub struct PlacedFix {
    pub start: u32,
    pub end: u32,
    pub text: String,
}

type Encoded = Result<Vec<u8>, SyntaxError>;

pub struct Offered {
    name: &'static str,
    extensions: &'static [&'static str],
    kinds: fn() -> Vec<Shape>,
    encoded: fn(&str) -> Encoded,
}

impl Offered {
    #[must_use]
    pub const fn of<L: Language>() -> Self {
        Self {
            name: L::NAME,
            extensions: L::EXTENSIONS,
            kinds: L::kinds,
            encoded: |raw| L::read(raw).map(|document| encode(document.tree(), document.source())),
        }
    }
}

#[derive(Serialize)]
struct Described {
    name: &'static str,
    extensions: &'static [&'static str],
    kinds: Vec<Shape>,
}

#[derive(Serialize)]
struct Languages {
    version: &'static str,
    languages: Vec<Described>,
}

pub fn describe_languages(offered: &[Offered]) -> Result<String, String> {
    let languages = offered
        .iter()
        .map(|language| Described {
            name: language.name,
            extensions: language.extensions,
            kinds: (language.kinds)(),
        })
        .collect();
    serde_json::to_string(&Languages {
        version: crate::VERSION,
        languages,
    })
    .map_err(|error| error.to_string())
}

fn problem_in(raw: &str, error: SyntaxError) -> Problem {
    let place = error.place(raw);
    Problem {
        line: place.line,
        column: place.column,
        message: error.message,
    }
}

fn read_one(root: &Path, path: String, offered: &Offered) -> Result<Option<TreeFile>, String> {
    let mut file = TreeFile {
        path,
        text: None,
        tree: None,
        problem: None,
    };
    let text = match std::fs::read_to_string(root.join(&file.path)) {
        Ok(text) => text,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) if error.kind() == ErrorKind::InvalidData => {
            file.problem = Some(Problem {
                line: 1,
                column: 1,
                message: "The file is not valid UTF-8, so it cannot be read".to_owned(),
            });
            return Ok(Some(file));
        }
        Err(error) => return Err(format!("{}: {error}", file.path)),
    };
    match catch_unwind(AssertUnwindSafe(|| (offered.encoded)(&text))) {
        Ok(Ok(tree)) => file.tree = Some(Buffer::from(tree)),
        Ok(Err(error)) => file.problem = Some(problem_in(&text, error)),
        Err(_) => return Err(format!("{}: the {} parser broke", file.path, offered.name)),
    }
    file.text = Some(text);
    Ok(Some(file))
}

pub fn read_trees(
    offered: &[Offered],
    root: &str,
    language: &str,
    paths: Vec<String>,
) -> Result<Vec<TreeFile>, String> {
    let offered = offered
        .iter()
        .find(|offered| offered.name == language)
        .ok_or_else(|| format!("no language {language}"))?;
    let root = Path::new(root);
    #[cfg(feature = "telemetry")]
    let span = tracing::info_span!(
        "vpa-lintframe.read_trees",
        "vpa-lintframe.language" = language
    );
    paths
        .into_par_iter()
        .filter_map(|path| {
            #[cfg(feature = "telemetry")]
            let _entered = span.enter();
            read_one(root, path, offered).transpose()
        })
        .collect()
}

#[must_use]
pub fn place_fixes(written: &str, fixes: Vec<PlacedFix>) -> Vec<PlacedFix> {
    let places = Written::new(written);
    let index = Index::default();
    let units = |at| index.units_before(written, written.floor_char_boundary(at)) as u32;
    fixes
        .into_iter()
        .map(|PlacedFix { start, end, text }| {
            let edit = places.edit(&Edit {
                start: start as usize,
                end: end as usize,
                text,
            });
            PlacedFix {
                start: units(edit.start),
                end: units(edit.end),
                text: edit.text,
            }
        })
        .collect()
}

#[macro_export]
macro_rules! languages {
    ($($language:ty),+ $(,)?) => {
        #[allow(unsafe_code)]
        mod __vpa_lintframe_languages {
            use super::*;
            use $crate::__private::napi;
            use $crate::tree::addon;

            const OFFERED: &[addon::Offered] = &[$(addon::Offered::of::<$language>()),+];

            #[$crate::__private::napi_derive::napi]
            pub fn languages() -> napi::Result<String> {
                addon::describe_languages(OFFERED).map_err(napi::Error::from_reason)
            }

            #[$crate::__private::napi_derive::napi]
            pub fn read_trees(
                root: String,
                language: String,
                paths: Vec<String>,
            ) -> napi::Result<Vec<addon::TreeFile>> {
                addon::read_trees(OFFERED, &root, &language, paths).map_err(napi::Error::from_reason)
            }

            #[$crate::__private::napi_derive::napi]
            pub fn place_fixes(written: String, fixes: Vec<addon::PlacedFix>) -> Vec<addon::PlacedFix> {
                addon::place_fixes(&written, fixes)
            }
        }
    };
}
