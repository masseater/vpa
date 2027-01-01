use vpa_lintframe::NoOptions;
use vpa_lintframe::tree::{TreeContext, TreeRule};

use crate::ini::{Ini, Tag};
use crate::toml::Toml;

pub struct HttpsOnly;

impl TreeRule for HttpsOnly {
    type Language = Toml;
    type Options = NoOptions;
    const NAME: &'static str = "https-only";
    const DESCRIPTION: &'static str = "Writes each address with https";
    const VISITS: &'static [&'static str] = &["string"];

    fn run(&self, id: u32, context: &mut TreeContext<'_, Self>) {
        let node = context.node(id);
        if let Some(at) = context.text_of(id).find("http://") {
            let scheme = node.start + at..node.start + at + "http".len();
            context.report_with_fix(
                node.start..node.end,
                "Write https",
                (scheme, "https".to_owned()),
            );
        }
    }
}

pub struct OneSection;

impl TreeRule for OneSection {
    type Language = Ini;
    type Options = NoOptions;
    const NAME: &'static str = "one-section";
    const DESCRIPTION: &'static str = "Leaves one section in a file";

    fn run_once(&self, context: &mut TreeContext<'_, Self>) {
        for (_, section) in context.tree().of(Tag::Section).skip(1) {
            context.report(
                section.start..section.end,
                "Move this section to its own file",
            );
        }
    }
}
