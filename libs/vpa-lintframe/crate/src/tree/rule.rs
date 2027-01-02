use crate::narrow::narrow;
use std::ops::Range;

use serde::de::DeserializeOwned;

use super::kinds::{Kind as _, Tag as _};
use super::language::{Language, Read, Reading, reads_path};
use super::nodes::{Node, Tree};
use crate::{Context, File, Finding, Refused, Rule};

type KindOf<L> = <<L as Language>::Document as Reading>::Kind;

pub struct TreeContext<'run, R: TreeRule> {
    file: &'run File,
    read: &'run Read<<R::Language as Language>::Document>,
    options: &'run R::Options,
    findings: Vec<Finding>,
}

impl<'run, R: TreeRule> TreeContext<'run, R> {
    #[must_use]
    pub const fn file(&self) -> &'run File {
        self.file
    }

    #[must_use]
    pub const fn options(&self) -> &'run R::Options {
        self.options
    }

    #[must_use]
    pub const fn document(&self) -> &'run <R::Language as Language>::Document {
        &self.read.document
    }

    #[must_use]
    pub fn tree(&self) -> &'run Tree<KindOf<R::Language>> {
        self.read.document.tree()
    }

    #[must_use]
    pub fn node(&self, id: u32) -> &'run Node<KindOf<R::Language>> {
        self.tree().node(id)
    }

    #[must_use]
    pub fn text(&self) -> &'run str {
        &self.read.document.source().text
    }

    #[must_use]
    pub fn text_of(&self, id: u32) -> &'run str {
        let node = self.node(id);
        &self.text()[node.start..node.end]
    }

    pub fn report(&mut self, bytes: Range<usize>, message: impl Into<String>) {
        self.findings
            .push(self.read.finding(self.file, bytes, message));
    }

    pub fn report_with_fix(
        &mut self,
        bytes: Range<usize>,
        message: impl Into<String>,
        (replaced, text): (Range<usize>, String),
    ) {
        let mut finding = self.read.finding(self.file, bytes, message);
        finding.fix = Some(self.read.fix(self.file, replaced, text));
        self.findings.push(finding);
    }
}

pub trait TreeRule: Sized {
    type Language: Language;
    type Options: DeserializeOwned;
    const NAME: &'static str;
    const DESCRIPTION: &'static str;
    const READS_OTHER_FILES: bool = false;
    const VISITS: &'static [&'static str] = &[];

    fn should_run(&self, _: &TreeContext<'_, Self>) -> bool {
        true
    }

    fn run_once(&self, _: &mut TreeContext<'_, Self>) {}

    fn run(&self, _: u32, _: &mut TreeContext<'_, Self>) {}
}

fn visited<R: TreeRule>() -> Result<Vec<u16>, Refused> {
    if R::VISITS.is_empty() {
        return Ok(Vec::new());
    }
    let shapes = R::Language::kinds();
    R::VISITS
        .iter()
        .map(|visited| {
            shapes
                .iter()
                .position(|shape| shape.0 == *visited)
                .map(narrow)
                .ok_or_else(|| {
                    let language = R::Language::NAME;
                    Refused::new(format!("{language} has no kind of node named {visited}"))
                })
        })
        .collect()
}

fn run_on<R: TreeRule>(rule: &R, context: &mut TreeContext<'_, R>, codes: &[u16]) {
    let tree = context.tree();
    if !(codes.is_empty() || tree.has(codes)) || !rule.should_run(context) {
        return;
    }
    rule.run_once(context);
    if !codes.is_empty() {
        for (id, node) in tree.iter() {
            if codes.contains(&node.kind.tag().code()) {
                rule.run(id, context);
            }
        }
    }
}

impl<R: TreeRule> Rule for R {
    type Read = serde_json::Value;
    type Options = R::Options;
    const NAME: &'static str = R::NAME;
    const DESCRIPTION: &'static str = R::DESCRIPTION;
    const READS_OTHER_FILES: bool = R::READS_OTHER_FILES;
    const EXTENSIONS: &'static [&'static str] = <R::Language as Language>::EXTENSIONS;

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        let codes = visited::<R>()?;
        let files = context
            .files()
            .iter()
            .filter(|file| reads_path(Self::EXTENSIONS, &file.path));
        for file in files {
            let read = file.read_as::<R::Language>();
            let read = match read.as_ref() {
                Ok(read) => read,
                Err(error) => {
                    context.report(error.finding(file));
                    continue;
                }
            };
            let mut of_file = TreeContext {
                file,
                read,
                options: context.options(),
                findings: Vec::new(),
            };
            run_on(self, &mut of_file, &codes);
            for finding in of_file.findings {
                context.report(finding);
            }
        }
        Ok(())
    }
}
