use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use napi::bindgen_prelude::{Buffer, Result};
use napi_derive::napi;
use rayon::prelude::*;
use tracing::info_span;
use vpa_lintframe::Lines;
use vpa_treelint::data::{Document, SyntaxError};
use vpa_treelint::source::Source;
use vpa_treelint::{json, markdown, yaml};

#[napi(object)]
pub struct Problem {
    pub line: u32,
    pub column: u32,
    pub message: String,
}

#[napi(object)]
pub struct TreeFile {
    pub path: String,
    pub language: String,
    pub text: Option<String>,
    pub tree: Option<Buffer>,
    pub problem: Option<Problem>,
}

fn problem_in(raw: &str, error: SyntaxError) -> Problem {
    let source = Source::new(raw);
    let at = source.text.floor_char_boundary(error.at);
    let place = Lines::new(&source.text).place(at..at);
    Problem {
        line: place.line,
        column: place.column,
        message: error.message,
    }
}

const fn language_of(path: &str) -> &'static str {
    match path.as_bytes() {
        [.., b'.', b'y', b'm', b'l'] | [.., b'.', b'y', b'a', b'm', b'l'] => "yaml",
        [.., b'.', b'm', b'd'] => "markdown",
        _ => "json",
    }
}

fn encoded(language: &str, raw: &str) -> std::result::Result<Vec<u8>, SyntaxError> {
    match language {
        "yaml" => yaml::read(raw).map(|document| Document::encode(&document)),
        "markdown" => Ok(markdown::Document::parse(raw).encode()),
        _ => json::read(raw).map(|document| Document::encode(&document)),
    }
}

fn read_one(root: &Path, path: String) -> Result<Option<TreeFile>> {
    let _file = info_span!("treelint.file", "code.file.path" = path).entered();
    let language = language_of(&path);
    let file = TreeFile {
        path,
        language: language.to_owned(),
        text: None,
        tree: None,
        problem: None,
    };
    let text = match std::fs::read_to_string(root.join(&file.path)) {
        Ok(text) => text,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) if error.kind() == ErrorKind::InvalidData => {
            let message = "The file is not valid UTF-8, so treelint cannot read it".to_owned();
            return Ok(Some(TreeFile {
                problem: Some(Problem {
                    line: 1,
                    column: 1,
                    message,
                }),
                ..file
            }));
        }
        Err(error) => return Err(napi::Error::from_reason(format!("{}: {error}", file.path))),
    };
    let (tree, problem) = match encoded(language, &text) {
        Ok(tree) => (Some(Buffer::from(tree)), None),
        Err(error) => (None, Some(problem_in(&text, error))),
    };
    Ok(Some(TreeFile {
        text: Some(text),
        tree,
        problem,
        ..file
    }))
}

#[napi]
pub fn read_trees(root: String, paths: Vec<String>) -> Result<Vec<TreeFile>> {
    let span = info_span!("treelint.read_trees", "treelint.files" = paths.len());
    let root = PathBuf::from(root);
    paths
        .into_par_iter()
        .filter_map(|path| {
            let _entered = span.enter();
            read_one(&root, path).transpose()
        })
        .collect()
}
