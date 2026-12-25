use vpa_lintframe::{Context, Finding, Rule, plugin};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

pub struct NoTodo;

impl Rule for NoTodo {
    type Read = serde_json::Value;
    const NAME: &'static str = "no-todo";
    const DESCRIPTION: &'static str = "Leaves no TODO in a file";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        let word = context.options()["word"].as_str().unwrap_or("TODO");
        for file in context.files() {
            if let Some(at) = file.text.find(word) {
                context.report(Finding {
                    file: file.path.clone(),
                    message: format!("{word} is left"),
                    fix: Some(file.fix(at..at + word.len(), "DONE")),
                    ..Finding::default()
                });
            }
        }
    }
}

pub struct SeesSiblings;

impl Rule for SeesSiblings {
    type Read = serde_json::Value;
    const NAME: &'static str = "sees-siblings";
    const DESCRIPTION: &'static str = "Reads the files next to each file";
    const READS_OTHER_FILES: bool = true;

    fn check(&self, _context: &mut Context<'_, Self::Read>) {}
}

pub struct Breaks;

impl Rule for Breaks {
    type Read = serde_json::Value;
    const NAME: &'static str = "breaks";
    const DESCRIPTION: &'static str = "Fails on every file";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        assert!(context.files().is_empty(), "it cannot read a file");
    }
}

plugin!(NoTodo, SeesSiblings, Breaks);
