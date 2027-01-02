use std::any::Any;
use std::panic::{AssertUnwindSafe, catch_unwind, set_hook, take_hook};
use std::{mem, slice};

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::{Call, Found, Input, Meta};

#[derive(Serialize)]
struct Failed {
    #[serde(skip_serializing_if = "Option::is_none")]
    call: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    file: Option<String>,
    reason: String,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Answer {
    Found(Found),
    Failed { failed: Failed },
}

fn said_by(panic: &(dyn Any + Send)) -> &str {
    panic
        .downcast_ref::<String>()
        .map(String::as_str)
        .or_else(|| panic.downcast_ref::<&str>().copied())
        .unwrap_or("it gave no message")
}

fn caught<Given>(check: impl FnOnce() -> Result<Given, String>) -> Result<Given, String> {
    catch_unwind(AssertUnwindSafe(check)).map_err(|panic| said_by(&*panic).to_owned())?
}

fn left_with_culprit<Read>(
    input: &mut Input<Read>,
    fails: impl Fn(&Input<Read>) -> bool,
) -> Option<String> {
    let files = mem::take(&mut input.files);
    if fails(input) {
        input.files = files;
        return None;
    }
    let mut innocent = Vec::with_capacity(files.len());
    for file in files {
        input.files.push(file);
        if fails(input) {
            return input.files.first().map(|file| file.path.clone());
        }
        innocent.append(&mut input.files);
    }
    input.files = innocent;
    None
}

fn blamed<Read, Answered>(
    mut input: Input<Read>,
    calls: &[Call],
    check: impl Fn(&Input<Read>, &[Call]) -> Result<Answered, String>,
    reason: String,
) -> Failed {
    let loud = take_hook();
    set_hook(Box::new(|_| {}));
    let file = left_with_culprit(&mut input, |input| {
        caught(|| check(input, calls)).is_err_and(|said| said == reason)
    });
    let rule = calls.iter().enumerate().find_map(|(index, call)| {
        let said = caught(|| check(&input, slice::from_ref(call))).err()?;
        Some((index, said))
    });
    set_hook(loud);
    match rule {
        Some((index, reason)) => Failed {
            call: Some(index),
            file,
            reason,
        },
        None => Failed {
            call: None,
            file,
            reason,
        },
    }
}

pub fn misfits(rules: &[Meta], name: &str, options: &str) -> Result<String, String> {
    let options: Value = serde_json::from_str(options)
        .map_err(|error| format!("could not read the options: {error}"))?;
    let rule = rules
        .iter()
        .find(|rule| rule.name == name)
        .ok_or_else(|| format!("no rule {name}"))?;
    let misfits = caught(|| Ok(rule.options.misfits(&options)))?;
    serde_json::to_string(&misfits).map_err(|error| error.to_string())
}

pub fn answer<Read: DeserializeOwned, Answered: Into<Found>>(
    input: &[u8],
    rules: &str,
    check: impl Fn(&Input<Read>, &[Call]) -> Result<Answered, String>,
) -> Result<String, String> {
    let input: Input<Read> = str::from_utf8(input)
        .map_err(|error| error.to_string())
        .and_then(|text| serde_json::from_str(text).map_err(|error| error.to_string()))
        .map_err(|error| format!("could not read the input: {error}"))?;
    let calls: Vec<Call> = serde_json::from_str(rules)
        .map_err(|error| format!("could not read the rules to run: {error}"))?;
    let answer = match caught(|| check(&input, &calls)) {
        Err(reason) => Answer::Failed {
            failed: blamed(input, &calls, check, reason),
        },
        Ok(found) => {
            let found: Found = found.into();
            if found.findings.len() != calls.len() {
                return Err(format!(
                    "the plugin answered {} of {} rules",
                    found.findings.len(),
                    calls.len()
                ));
            }
            Answer::Found(found)
        }
    };
    serde_json::to_string(&answer).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use serde::Deserialize;
    use serde_json::{Value, json};

    use super::answer;
    use crate::{Call, Context, Finding, Found, Input, NoOptions, Refused, Rule, run};

    #[derive(Deserialize)]
    struct Marked {
        mark: Option<String>,
    }

    struct Shout;

    impl Rule for Shout {
        type Read = Value;
        type Options = Marked;
        const NAME: &'static str = "shout";
        const DESCRIPTION: &'static str = "Leaves no exclamation mark";

        fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
            let marks = context
                .options()
                .mark
                .clone()
                .unwrap_or_else(|| "!".to_owned());
            for file in context.files() {
                for (at, _) in file.text.match_indices(&marks) {
                    context.report(Finding {
                        file: file.path.clone(),
                        message: format!("{marks} in {}", context.root()),
                        fix: Some(file.fix(at..at + marks.len(), ".")),
                        ..Finding::default()
                    });
                }
            }
            Ok(())
        }
    }

    struct NeedsText;

    impl Rule for NeedsText {
        type Read = Value;
        type Options = NoOptions;
        const NAME: &'static str = "needs-text";
        const DESCRIPTION: &'static str = "Fails on an empty file";

        fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
            for file in context.files() {
                assert!(!file.text.is_empty(), "it is empty");
            }
            Ok(())
        }
    }

    struct NeedsRead;

    impl Rule for NeedsRead {
        type Read = Value;
        type Options = NoOptions;
        const NAME: &'static str = "needs-read";
        const DESCRIPTION: &'static str = "Fails without words, whatever the files are";

        fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
            assert_ne!(context.read()["kind"], "words", "no words");
            Ok(())
        }
    }

    struct NeedsFirst;

    impl Rule for NeedsFirst {
        type Read = Value;
        type Options = NoOptions;
        const NAME: &'static str = "needs-first";
        const DESCRIPTION: &'static str = "Fails when 0.md is not there or stands next to 1.md";

        fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
            let paths: Vec<&str> = context
                .files()
                .iter()
                .map(|file| file.path.as_str())
                .collect();
            assert_eq!(paths.first(), Some(&"0.md"), "0.md is not there");
            assert!(!paths.contains(&"1.md"), "1.md is there too");
            Ok(())
        }
    }

    struct Refuses;

    impl Rule for Refuses {
        type Read = Value;
        type Options = NoOptions;
        const NAME: &'static str = "refuses";
        const DESCRIPTION: &'static str = "Refuses 1.md";

        fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
            context
                .files()
                .iter()
                .find(|file| file.path == "1.md")
                .map_or(Ok(()), |file| {
                    Err(Refused::new(format!("it does not take {}", file.path)))
                })
        }
    }

    fn input(texts: &[&str]) -> Vec<u8> {
        let files: Vec<Value> = texts
            .iter()
            .enumerate()
            .map(|(index, text)| json!({ "path": format!("{index}.md"), "text": text }))
            .collect();
        json!({ "root": "/r", "files": files, "read": { "kind": "words" } })
            .to_string()
            .into_bytes()
    }

    fn check(input: &Input<Value>, calls: &[Call]) -> Result<Vec<Vec<Finding>>, String> {
        calls
            .iter()
            .map(|call| match call.name.as_str() {
                Shout::NAME => run(&Shout, input, &call.options),
                Refuses::NAME => run(&Refuses, input, &call.options),
                NeedsText::NAME => run(&NeedsText, input, &call.options),
                NeedsRead::NAME => run(&NeedsRead, input, &call.options),
                NeedsFirst::NAME => run(&NeedsFirst, input, &call.options),
                name => Err(format!("no rule {name}")),
            })
            .collect()
    }

    fn answered(texts: &[&str], rules: &Value) -> Value {
        let answered = answer(&input(texts), &rules.to_string(), check).expect("an answer");
        serde_json::from_str(&answered).expect("JSON")
    }

    #[test]
    fn every_rule_is_answered_in_the_order_it_was_asked() {
        assert_eq!(
            answered(
                &["a?", "é!"],
                &json!([
                    { "name": "shout", "options": { "mark": "?" } },
                    { "name": "needs-text", "options": {} },
                    { "name": "shout", "options": {} },
                ])
            ),
            json!({ "findings": [
                [{ "file": "0.md", "message": "? in /r", "fix": { "start": 1, "end": 2, "text": "." } }],
                [],
                [{ "file": "1.md", "message": "! in /r", "fix": { "start": 1, "end": 2, "text": "." } }],
            ] })
        );
    }

    #[test]
    fn a_rule_that_refuses_a_file_is_named_with_it() {
        assert_eq!(
            answered(
                &["a", "b"],
                &json!([
                    { "name": "shout", "options": {} },
                    { "name": "refuses", "options": {} },
                ])
            ),
            json!({ "failed": { "call": 1, "file": "1.md", "reason": "it does not take 1.md" } })
        );
    }

    #[test]
    fn a_rule_that_panics_is_named_with_the_first_file_that_makes_it_panic() {
        assert_eq!(
            answered(
                &["a", "b", "", ""],
                &json!([
                    { "name": "shout", "options": {} },
                    { "name": "needs-text", "options": {} },
                ])
            ),
            json!({ "failed": { "call": 1, "file": "2.md", "reason": "it is empty" } })
        );
    }

    #[test]
    fn a_rule_that_panics_without_any_file_is_named_alone() {
        assert_eq!(
            answered(
                &["a", ""],
                &json!([
                    { "name": "shout", "options": {} },
                    { "name": "needs-read", "options": {} },
                    { "name": "needs-text", "options": {} },
                ])
            )["failed"]["call"],
            json!(1)
        );
        let told = answered(&["a"], &json!([{ "name": "needs-read", "options": {} }]));
        assert_eq!(told["failed"].get("file"), None);
    }

    #[test]
    fn a_file_that_makes_a_rule_panic_in_another_way_is_not_named() {
        assert_eq!(
            answered(
                &["a", "b", "c"],
                &json!([{ "name": "needs-first", "options": {} }])
            ),
            json!({ "failed": { "call": 0, "reason": "1.md is there too" } })
        );
    }

    #[test]
    fn a_panic_that_no_rule_repeats_alone_is_told_without_a_rule() {
        let rules = json!([{ "name": "a", "options": {} }, { "name": "b", "options": {} }]);
        let answered = answer::<Value, Found>(&input(&["a"]), &rules.to_string(), |_, calls| {
            assert!(calls.len() < 2, "two at once");
            Ok(Found::default())
        });
        assert_eq!(
            answered.as_deref(),
            Ok(r#"{"failed":{"reason":"two at once"}}"#)
        );
    }

    #[test]
    fn a_plugin_that_leaves_a_rule_unanswered_fails() {
        let rules = json!([{ "name": "shout", "options": {} }]).to_string();
        let failed = answer::<Value, Found>(&input(&["a"]), &rules, |_, _| Ok(Found::default()));
        assert_eq!(failed, Err("the plugin answered 0 of 1 rules".to_owned()));
    }

    #[test]
    fn a_plugin_names_what_it_read_for_a_file() {
        let rules = json!([{ "name": "shout", "options": {} }]).to_string();
        let answered = answer::<Value, Found>(&input(&["a"]), &rules, |input, _| {
            let read = vec!["parts/one.md".to_owned(), "parts".to_owned()];
            Ok(Found {
                findings: vec![Vec::new()],
                reads: BTreeMap::from([(input.files[0].path.clone(), read)]),
            })
        });
        assert_eq!(
            answered.as_deref(),
            Ok(r#"{"findings":[[]],"reads":{"0.md":["parts/one.md","parts"]}}"#)
        );
    }
}
