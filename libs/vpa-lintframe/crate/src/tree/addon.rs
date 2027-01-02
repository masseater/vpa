use crate::narrow::narrow;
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
pub struct TextFile {
    pub path: String,
    pub text: String,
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

const fn names_no_file(kind: ErrorKind) -> bool {
    matches!(
        kind,
        ErrorKind::NotADirectory
            | ErrorKind::IsADirectory
            | ErrorKind::InvalidFilename
            | ErrorKind::InvalidInput
    )
}

fn read_text(
    root: &Path,
    path: String,
    is_absent: fn(ErrorKind) -> bool,
) -> Result<Option<TreeFile>, String> {
    let (text, problem) = match std::fs::read_to_string(root.join(&path)) {
        Ok(text) => (Some(text), None),
        Err(error) if error.kind() == ErrorKind::NotFound || is_absent(error.kind()) => {
            return Ok(None);
        }
        Err(error) if error.kind() == ErrorKind::InvalidData => {
            let problem = Problem {
                line: 1,
                column: 1,
                message: "The file is not valid UTF-8, so it cannot be read".to_owned(),
            };
            (None, Some(problem))
        }
        Err(error) => return Err(format!("{path}: {error}")),
    };
    Ok(Some(TreeFile {
        path,
        text,
        tree: None,
        problem,
    }))
}

fn add_tree(file: &mut TreeFile, offered: &Offered) -> Result<(), String> {
    if let Some(text) = &file.text {
        match catch_unwind(AssertUnwindSafe(|| (offered.encoded)(text))) {
            Ok(Ok(tree)) => file.tree = Some(Buffer::from(tree)),
            Ok(Err(error)) => file.problem = Some(problem_in(text, error)),
            Err(_) => return Err(format!("{}: the {} parser broke", file.path, offered.name)),
        }
    }
    Ok(())
}

fn named<'a>(offered: &'a [Offered], language: &str) -> Result<&'a Offered, String> {
    offered
        .iter()
        .find(|offered| offered.name == language)
        .ok_or_else(|| format!("no language {language}"))
}

pub fn find_text(root: &str, path: String) -> Result<Option<String>, String> {
    read_text(Path::new(root), path, names_no_file).map(|read| read.and_then(|file| file.text))
}

pub fn read_texts(root: &str, paths: Vec<String>) -> Result<Vec<TreeFile>, String> {
    let root = Path::new(root);
    paths
        .into_par_iter()
        .filter_map(|path| read_text(root, path, |_| false).transpose())
        .collect()
}

pub fn parse_trees(
    offered: &[Offered],
    language: &str,
    files: Vec<TextFile>,
) -> Result<Vec<TreeFile>, String> {
    let offered = named(offered, language)?;
    #[cfg(feature = "telemetry")]
    let span = tracing::info_span!(
        "vpa-lintframe.parse_trees",
        "vpa-lintframe.language" = language
    );
    files
        .into_par_iter()
        .map(|TextFile { path, text }| {
            #[cfg(feature = "telemetry")]
            let _entered = span.enter();
            let mut file = TreeFile {
                path,
                text: Some(text),
                tree: None,
                problem: None,
            };
            add_tree(&mut file, offered)?;
            file.text = None;
            Ok(file)
        })
        .collect()
}

pub fn read_trees(
    offered: &[Offered],
    root: &str,
    language: &str,
    paths: Vec<String>,
) -> Result<Vec<TreeFile>, String> {
    let offered = named(offered, language)?;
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
            let read = read_text(root, path, |_| false).and_then(|read| {
                read.map(|mut file| add_tree(&mut file, offered).map(|()| file))
                    .transpose()
            });
            read.transpose()
        })
        .collect()
}

#[must_use]
pub fn place_fixes(written: &str, fixes: Vec<PlacedFix>) -> Vec<PlacedFix> {
    let places = Written::new(written);
    let index = Index::default();
    let units = |at| narrow(index.units_before(written, written.floor_char_boundary(at)));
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
        #[expect(
            unsafe_code,
            reason = "napi writes the functions that Node.js calls as unsafe code"
        )]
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
            pub fn parse_trees(
                language: String,
                files: Vec<addon::TextFile>,
            ) -> napi::Result<Vec<addon::TreeFile>> {
                addon::parse_trees(OFFERED, &language, files).map_err(napi::Error::from_reason)
            }

            #[$crate::__private::napi_derive::napi]
            pub fn read_texts(
                root: String,
                paths: Vec<String>,
            ) -> napi::Result<Vec<addon::TreeFile>> {
                addon::read_texts(&root, paths).map_err(napi::Error::from_reason)
            }

            #[$crate::__private::napi_derive::napi]
            pub fn find_text(root: String, path: String) -> napi::Result<Option<String>> {
                addon::find_text(&root, path).map_err(napi::Error::from_reason)
            }

            #[$crate::__private::napi_derive::napi]
            pub fn place_fixes(written: String, fixes: Vec<addon::PlacedFix>) -> Vec<addon::PlacedFix> {
                addon::place_fixes(&written, fixes)
            }
        }
    };
}
