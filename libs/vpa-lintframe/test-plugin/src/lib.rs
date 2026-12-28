use memchr::memmem::Finder;
use serde::Deserialize;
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

plugin!(NoTodo, SeesSiblings, Breaks);

vpa_lintframe::telemetry!();
