use std::collections::BTreeMap;

use memchr::memmem::Finder;
use serde::{Deserialize, Serialize};
use tracing::info_span;
use vpa_lintframe::{Context, Finding, NoOptions, Refused, Rule, plugin};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

pub struct NoTodo;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Word {
    word: String,
}

impl Default for Word {
    fn default() -> Self {
        Self {
            word: "TODO".to_owned(),
        }
    }
}

impl Rule for NoTodo {
    type Read = serde_json::Value;
    type Options = Word;
    const NAME: &'static str = "no-todo";
    const DESCRIPTION: &'static str = "Leaves no TODO in a file";

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        let _rule = info_span!("no-todo", files = context.files().len()).entered();
        let word = context.options().word.clone();
        let finder = Finder::new(&word);
        for file in context.files() {
            let _file = info_span!("file", "code.file.path" = file.path.as_str()).entered();
            if let Some(at) = finder.find(file.text.as_bytes()) {
                context.report(Finding {
                    file: file.path.clone(),
                    message: format!("{word} is left"),
                    fix: Some(file.fix(at..at + word.len(), "DONE")),
                    ..Finding::default()
                });
            }
        }
        Ok(())
    }
}

pub struct SeesSiblings;

impl Rule for SeesSiblings {
    type Read = serde_json::Value;
    type Options = NoOptions;
    const NAME: &'static str = "sees-siblings";
    const DESCRIPTION: &'static str = "Reads the files next to each file";
    const READS_OTHER_FILES: bool = true;

    fn check(&self, _context: &mut Context<'_, Self>) -> Result<(), Refused> {
        Ok(())
    }
}

pub struct Breaks;

impl Rule for Breaks {
    type Read = serde_json::Value;
    type Options = NoOptions;
    const NAME: &'static str = "breaks";
    const DESCRIPTION: &'static str = "Fails on every file";

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        if context.files().is_empty() {
            Ok(())
        } else {
            Err(Refused::new("it cannot read a file"))
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum Style {
    Dash,
    TwoStars,
}

#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum Lines {
    Every(f64),
    PerLevel(Vec<f64>),
}

#[derive(Deserialize, Serialize)]
struct Depth {
    deep: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    most: Option<i32>,
}

#[derive(Deserialize)]
struct Ends {
    low: i32,
    high: i32,
}

#[derive(Deserialize, Serialize)]
#[serde(try_from = "Ends")]
struct Range {
    low: i32,
    high: i32,
}

impl TryFrom<Ends> for Range {
    type Error = &'static str;

    fn try_from(Ends { low, high }: Ends) -> Result<Self, Self::Error> {
        if low < high {
            return Ok(Self { low, high });
        }
        Err("low is not below high")
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Everything {
    word: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    most: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    share: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    style_of: Option<Style>,
    #[serde(skip_serializing_if = "Option::is_none")]
    depth: Option<Depth>,
    #[serde(skip_serializing_if = "Option::is_none")]
    names: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pair: Option<(String, bool)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    table: Option<BTreeMap<String, Depth>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    lines: Option<Lines>,
    #[serde(skip_serializing_if = "Option::is_none")]
    range: Option<Range>,
}

pub struct SaysOptions;

impl Rule for SaysOptions {
    type Read = serde_json::Value;
    type Options = Everything;
    const NAME: &'static str = "says-options";
    const DESCRIPTION: &'static str = "Tells the options that it received";

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        let message = serde_json::to_string(context.options())
            .map_err(|error| Refused::new(error.to_string()))?;
        for file in context.files() {
            context.report(Finding {
                file: file.path.clone(),
                message: message.clone(),
                ..Finding::default()
            });
        }
        Ok(())
    }
}

plugin!(NoTodo, SeesSiblings, Breaks, SaysOptions);

vpa_lintframe::telemetry!();
