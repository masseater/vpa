use vpa_lintframe::{Context, Finding, Fix, Rule, plugin};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

pub struct NoTodo;

impl Rule for NoTodo {
    type Read = serde_json::Value;
    const NAME: &'static str = "no-todo";
    const DESCRIPTION: &'static str = "Leaves no TODO in a file";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        let found: Vec<Finding> = context
            .files()
            .iter()
            .filter_map(|file| {
                let at = file.text.find("TODO")?;
                Some(Finding {
                    file: file.path.clone(),
                    message: "TODO is left".to_owned(),
                    fix: Some(Fix::new(&file.text, at..at + "TODO".len(), "DONE")),
                    ..Finding::default()
                })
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
