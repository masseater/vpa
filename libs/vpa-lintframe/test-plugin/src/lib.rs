use vpa_lintframe::{Context, Finding, Rule, plugin};

pub struct NoTodo;

impl Rule for NoTodo {
    type Read = serde_json::Value;
    const NAME: &'static str = "no-todo";
    const DESCRIPTION: &'static str = "Leaves no TODO in a file";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        let found: Vec<Finding> = context
            .files()
            .iter()
            .filter(|file| file.text.contains("TODO"))
            .map(|file| Finding {
                file: file.path.clone(),
                message: "TODO is left".to_owned(),
                ..Finding::default()
            })
            .collect();
        for finding in found {
            context.report(finding);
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

plugin!(NoTodo, SeesSiblings);
