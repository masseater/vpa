use std::borrow::Cow;

use vpa_lintframe::{Call, Finding, Input, Meta, NoOptions, Options, plugin};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

const fn named_twice(description: &'static str) -> Meta {
    Meta {
        name: Cow::Borrowed("twice"),
        description: Cow::Borrowed(description),
        reads_other_files: false,
        extensions: &[],
        options: Options::of::<NoOptions>(),
    }
}

#[must_use]
pub fn described() -> Vec<Meta> {
    vec![named_twice("first"), named_twice("second")]
}

pub fn run(_input: &Input<serde_json::Value>, calls: &[Call]) -> Result<Vec<Vec<Finding>>, String> {
    Ok(calls.iter().map(|_| Vec::new()).collect())
}

plugin!(rules: described, check: run);
