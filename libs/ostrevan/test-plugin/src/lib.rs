use ostrevan::{Context, Dependencies, Finding, Rule, plugin};

pub struct NoGitSpecifier;

impl Rule for NoGitSpecifier {
    type Read = Dependencies;
    const NAME: &'static str = "no-git-specifier";
    const DESCRIPTION: &'static str = "Takes no dependency from a Git repository";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        let found: Vec<Finding> = context
            .read()
            .dependencies
            .iter()
            .filter(|dependency| dependency.specifier.starts_with("github:"))
            .map(|dependency| Finding {
                file: dependency.manifest.clone(),
                message: format!("{} comes from Git", dependency.name),
                ..Finding::default()
            })
            .collect();
        for finding in found {
            context.report(finding);
        }
    }
}

plugin!(NoGitSpecifier);
