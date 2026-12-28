---
name: write-linter
description: Use when writing a linter that is a vpa tool with @r_masseater/vpa-lintframe, so that its key in vite.config.ts takes extends, plugins, rules, overrides and ignores, it picks its files from Git, remembers findings per file and runs rules written in TypeScript or in Rust from the same plugins, or when such a linter fails with an unknown rule id, a warn entry, overrides in a repository-wide linter or an addon built for another version.
---

# write-linter

`defineLinter` takes how the linter reads its files and returns the settings schema, the `check` for `defineTool`, and the functions that define rules and plugins. The frame folds the settings, picks the files, leaves out those whose findings it remembers, groups the rest by the rules that apply and hands the groups to `lint`.

## 前提

- <skill:@r_masseater/vpa#write-tool>

## Setup

1. Define the linter with its own settings, the globs of the files it reads, its scope and `lint`.

   ```ts
   import { defineLinter } from "@r_masseater/vpa-lintframe";
   import { Schema } from "effect";

   type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

   export interface WordRule extends RuleMeta {
     readonly word: string;
   }

   export const OwnSchema = Schema.Struct({ marker: Schema.optionalKey(Schema.String) });

   export const linter = defineLinter<WordRule, typeof OwnSchema.fields>({
     files: ["**/*.md"],
     scope: "file",
     settings: OwnSchema,
     lint,
   });
   ```

2. Hand the linter to `defineTool`.

   ```ts
   const WORDS = defineTool({
     key: "words",
     manifest,
     module: import.meta.url,
     settings: linter.settings,
     check: linter.check,
     rules: linter.rules,
   });

   export const words = (): typeof WORDS => WORDS;
   ```

3. Write the official rules in a `<linter>-rules` package with `defineRule` and `definePlugin`, and give it a `recommended()` that returns settings for `extends`.

## Core Patterns

### Settings

The key takes the linter's own fields and five more.

- `extends`: settings below this one. A rule in the upper layer wins, and `"error"` without options keeps the options written last below it, also when a layer between them says `"off"`. `overrides` and `ignores` add up.
- `plugins`: a name for each plugin. A rule's id is `<plugin>/<rule>`.
- `rules`: `"off"`, `"error"` or `["error", options]`. `"warn"` fails the decoding.
- `overrides`: rules for the files that match `files`, applied in order after `rules`.
- `ignores`: globs of files not to check.

The linter's own fields are layered in the same order. An object is merged key by key at every depth, and any other value, a list included, replaces the one below it.

An id that no plugin has fails before any file is read. `resolve` returns the rules that apply to one file, which is how a test checks the folding. `plan` returns the groups for a list of paths that the caller gives, without asking Git or the disk, together with the number of rules that the settings switch on. It serves input that is no file of the repository, such as a commit message or the text in an editor.

`linter.rules` gives the tool its `--rules`, which prints each rule that is on, its description, the globs it applies to after `overrides` and `ignores`, and the number of files they pick.

### Tests

`@r_masseater/vpa-lintframe/testing` runs the finished tool on files written for the test. `lintFiles` returns an effect of the findings. The settings are values, so the plugins and rules under test go in as they are.

```ts
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";

const findings = lintFiles(words(), {
  files: { "docs/a.md": "TODO\n" },
  settings: { plugins: { words: plugin }, rules: { "words/todo": "error" } },
});
```

`selected` adds the pathspecs of the command line. A test that lints, changes a file and lints again takes `testRepository(tool, files)`, whose `root`, `write` and `lint` work on one repository until the scope of the test closes. A linter exports neither function again under its own name: whoever writes rules for it calls these with its tool.

### Files and scope

The files are those that `listGitFiles` of `@r_masseater/vpa` returns, narrowed to the arguments of the command, that match `files` and no `ignores`. They are the files that Git tracks or would add. Deleted files, links to a directory or to nothing and nested repositories are left out, and a file in a merge conflict comes once. With `scope: "file"`, `lint` receives groups of files that share the same rules and options. With `scope: "repository"`, it receives every file in one group, and `overrides` fail because the rules cannot differ by file. Such a linter also receives every file when the command names paths, and the frame keeps the findings in the files that those paths match.

### Cache

A file-scope linter keeps the findings of each file in `node_modules/.cache/<key>/findings.json`, those that no rule reports included, such as a syntax error. They are used while the bytes of the file, the rules and options that apply to it, the linter's own settings, the config files that were loaded, the lockfile, the addons and the versions of the frame and Node.js are the same.

Nothing is kept about a file that was written during the check. Nothing at all is kept while a config file, an addon or the lockfile may be newer than the process that loaded it, or while the linter runs from its own repository instead of `node_modules`, because its code then changes without a new version.

The frame knows only these inputs, so the linter keeps to the following.

- A rule that looks at anything other than the file it reports on, such as another file, the network or the clock, sets `meta.readsOtherFiles: true`, or `const READS_OTHER_FILES: bool = true;` in Rust. It runs on every check.
- Such a rule reads the other files from `root`. `groups` holds only the files that are left to lint.
- What the linter reports by itself, under an id that is no rule, is about the file being linted and follows from that file and its rules alone.
- On a file whose findings are kept, only the rules that read other files run. When the linter then reports something by itself, the frame lints that file again with all of its rules. With fewer rules it may report too much, such as a directive that looks unused, but it must not leave out what those rules cause.

### Rules written in Rust

A Rust rule implements `Rule` of the `vpa-lintframe` crate, and `plugin!` turns the rules into the exports of a napi addon. Take the crate as a Git dependency at the tag of the same version as the npm package, and deny `unsafe_code` rather than forbid it, since `plugin!` allows it in its own module.

```toml
[lib]
crate-type = ["cdylib"]

[dependencies]
vpa-lintframe = { git = "https://github.com/masseater/vpa", tag = "vpa-lintframe-v0.12.0" }
memchr = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"

[lints.rust]
unsafe_code = "deny"
```

```rust
use memchr::memmem::Finder;
use serde::Deserialize;
use vpa_lintframe::{Context, Finding, Refused, Rule, plugin};

pub struct NoTodo;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Word {
    word: String,
}

impl Default for Word {
    fn default() -> Self {
        Self { word: "TODO".to_owned() }
    }
}

impl Rule for NoTodo {
    type Read = serde_json::Value;
    type Options = Word;
    const NAME: &'static str = "no-todo";
    const DESCRIPTION: &'static str = "Leaves no TODO in a file";

    fn check(&self, context: &mut Context<'_, Self>) -> Result<(), Refused> {
        let word = context.options().word.clone();
        let finder = Finder::new(&word);
        for file in context.files() {
            for at in finder.find_iter(file.text.as_bytes()) {
                let bytes = at..at + word.len();
                context.report(Finding {
                    fix: Some(file.fix(bytes.clone(), "DONE")),
                    ..file.finding(bytes, format!("{word} is left"))
                });
            }
        }
        Ok(())
    }
}

plugin!(NoTodo);
```

`Options` is the type of the options that the settings give the rule, read before `check` runs. A rule without options takes `NoOptions`, which accepts only an empty object. Options that do not fit the type fail the check with `<rule> failed: could not read the options: <reason>`.

`file.finding` takes the range in bytes of the file's text and gives the line, column and length that the output shows, counted in UTF-16 units without the byte order mark. A range over several lines is as long as its part on the first one. For a text that is not a `File`, such as one that the linter normalized before parsing it, `Lines::new(text).place(bytes)` gives the same three numbers.

Set `fix` where the correction is certain. `file.fix` takes the range in bytes of the file's text too. `--fix` of the linter writes it, as <skill:@r_masseater/vpa#write-tool> describes for a `fix` returned by TypeScript.

`plugin!(NoTodo, NoFixme)` exports several rules, which share one `Read` type because they get the same input. The frame refuses to load a plugin in which two rules have the same name, Rust or Blood, since only the first of them would run. A plugin that knows its rules only at run time, such as one that wraps another linter, exports `plugin!(rules: described, check: run)`. `described()` returns a `Vec<Meta>`, and `run(&Input<Read>, &[Call])` gets all the rules to run at once and returns the findings of each in the same order, so it can parse a file once for all of them. A rule that cannot handle its input returns `Err(Refused::new(reason))`, and the check fails with `<rule> failed: <reason>`. A rule that panics fails the check with `<rule> panicked: <message>` and prints the panic, unless the release profile sets `panic = "abort"`, which ends Node.js. To see the time of each rule in the trace of the linter, open `tracing` spans in the rules, turn on the feature `telemetry` of the crate and write `vpa_lintframe::telemetry!();` once beside `plugin!`.

Put a module next to the `Cargo.toml` and export `linter.nativePlugin(import.meta.url)` from it. In a repository, the frame builds the crate with Cargo before the check, in the dev profile with its dependencies optimised. After an edit of a rule it rebuilds in under a second, where the release profile takes about 6 seconds, and checks about 10 times as fast as the plain dev profile. A published package carries the addon that `build-addon --profile release` builds, and the frame loads it from the package's `native` directory, or else from the platform package `<package>-<platform>` (such as `@scope/words-linux-x64-gnu`) whose `main` is the addon.

The linter picks the Rust rules of a group with `isNativeRule(active.rule)` and hands them all to one `checkNative({ root, files, read })(rules)` from `@r_masseater/vpa-lintframe/addon`. `Read` is the type of `read`, so a linter that reads files in TypeScript also has a crate that declares that type.

### Rules written in Blood

A Blood rule is a function that the plugin's `run` calls by the rule's name. Take the Blood half of the frame as a Git dependency at the same tag as a Rust crate, from `libs/vpa-lintframe/blood`, and pin the `blood` command in `dependencies` of `vite.config.ts` (<skill:@r_masseater/vpa-dependencies#install-cli-tools>) at the version that `toolchain` of `workspace.blood` names.

```blood
Package {
    name: "words"
    entry: "words"
    caps: []
    deps: [
        Dep {
            name: "vpa_lintframe"
            source: .Git { url: "https://github.com/masseater/vpa.git", tag: "vpa-lintframe-v0.9.0", path: "libs/vpa-lintframe/blood" }
            caps: []
            allow_ffi: true
        }
    ]
    ffi: Ffi { symbols: ["vpa_lintframe_*", "napi_register_module_v1"] }
}
```

```blood
namespace words

priv fn no_todo(input: vpa_lintframe.Input<std.json.Value>, mut found: Vec<vpa_lintframe.Finding>) {
    for file in input.files {
        if (try file.text.find("TODO")) is .Ok(at) {
            found.push(vpa_lintframe.Finding {
                file: file.path.clone(),
                message: "TODO is left",
                fix: .Some(file.fix(at, at + 4, "DONE")),
            })
        }
    }
}

priv fn run(
    input: vpa_lintframe.Input<std.json.Value>,
    call: vpa_lintframe.Call,
    mut found: Vec<vpa_lintframe.Finding>,
) -> Result<(), vpa_lintframe.Refused> {
    if call.name == "no-todo" {
        no_todo(input, mut found)
        return .Ok(())
    }
    .Err(vpa_lintframe.Refused { message: "no rule ${call.name}" })
}

@export("vpa_lintframe_rules")
pub fn rules(target: u64) -> u8 needs { vpa_lintframe.Answer } {
    vpa_lintframe.reply_rules([vpa_lintframe.Meta { name: "no-todo", description: "Leaves no TODO in a file" }], target)
}

@export("vpa_lintframe_check")
pub fn check(input: [u8], calls: [u8], target: u64) -> u8 needs { vpa_lintframe.Answer } {
    vpa_lintframe.reply_each<std.json.Value>(input, calls, target, run)
}

@export("napi_register_module_v1")
pub fn register(env: u64, exports: u64) -> u64 needs { vpa_lintframe.Bridge } {
    vpa_lintframe.register(env, exports)
}
```

The three exports are the same in every plugin, because Blood exports only the `@export` functions of the package that it builds. A rule that cannot check returns `.Err(Refused { message })`, and the check fails with `<rule> failed: <message>`. A plugin that runs all the rules at once, as `plugin!(rules:, check:)` does, calls `reply` with a `run(Input<Read>, [Call])` that returns the findings of each rule in order.

Put the module that exports `linter.nativePlugin(import.meta.url)` next to the `package.blood`. In a repository, the frame builds it with `blood build --release` into `node_modules/.cache/vpa-lintframe` of the nearest package. When its workspace has a `package.lock`, the frame runs `blood pkg fetch` first. `build-addon --crate <dir>/package.blood --profile release` builds the addon that a package publishes.

## Common Mistakes

- **`"warn"` in `rules`.** A finding either fails the check or is not a rule. Use `"error"` or `"off"`.
- **A rule that reads other files without `readsOtherFiles`.** The cache keeps its old findings after the other file changes.
- **A rule that takes `groups` for the whole repository.** From the second check on it sees only the files that changed. Read the others from `root`, or use `scope: "repository"`.
- **One `checkNative` call per rule.** Each call writes all the files out and has the addon parse them again, so ten rules take ten times as long. Pass every Rust rule of the group in one call.
- **An addon built for another version.** The check fails with `vpa-lintframe <version> で作ってあり、<version> と合わない`. Move the tag in `Cargo.toml` to the installed npm version.
- **A Rust rule that searches text with `str::find` or `match_indices`.** On the 438 files of the vpa repository they took 8 times the instructions of `memchr::memmem`. Build one `memchr::memmem::Finder` for the rule and search the bytes of each file with it.
- **A Rust rule that counts the column or the length in bytes.** The output counts UTF-16 units, so the mark moves on every line with a character outside ASCII, and tests in ASCII pass. Take both from `file.finding` or `Lines::place`.
- **`unsafe_code = "forbid"`.** `plugin!` cannot allow it inside the crate, and the build fails.
- **A Blood plugin without the `napi_register_module_v1` export, or with `ffi.symbols` leaving it out.** Node.js fails with `Module did not self-register`.
- **Loading one Blood plugin twice at once in an `it.effect` test.** Blood builds wait for each other on the Effect clock, which the test clock never moves, so the test hangs. Run such tests in a `layer(..., { excludeTestServices: true })`.
- **A Blood rule that traps, such as on an index out of range.** Blood cannot catch a trap, so the check fails with the trap's message and no rule name. Return `Refused` for what the rule cannot handle.

## Completion

- `resolve` returns the expected rules for a file after `extends` and `overrides`.
- With the linter installed from npm, a second `check` without changes lints no file, and changing one file lints only that file.
- A Rust rule's id appears in the findings next to the TypeScript rules.

## 出典

- [define-linter.ts](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa-lintframe/src/define-linter.ts)
- [fold.ts](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa-lintframe/src/fold.ts)
- [cache.ts](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa-lintframe/src/cache.ts)
- [native.ts](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa-lintframe/src/addon/native.ts)
- [lib.rs](https://github.com/masseater/vpa/blob/bfabd7960ec08778a8a8a974ae0c86e553366091/libs/vpa-lintframe/crate/src/lib.rs)
