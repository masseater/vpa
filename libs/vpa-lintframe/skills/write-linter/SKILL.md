---
name: write-linter
description: Use when writing a linter that is a vpa tool with @r_masseater/vpa-lintframe, so that its key in vite.config.ts takes extends, plugins, rules, overrides and ignores, it picks its files from Git, remembers findings per file and runs rules written in TypeScript or in Rust from the same plugins, or when such a linter fails with an unknown rule id, a warn entry, overrides in a repository-wide linter or an addon built for another version.
---

# write-linter

`defineLinter` takes how the linter reads its files and returns the settings schema, the `check` for `defineTool`, and the functions that define rules and plugins. The frame folds the settings, picks the files, groups them by the rules that apply, skips the files whose findings it remembers and calls `lint` once per group.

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
   });

   export const words = (): typeof WORDS => WORDS;
   ```

3. Write the official rules in a `<linter>-rules` package with `defineRule` and `definePlugin`, and give it a `recommended()` that returns settings for `extends`.

## Core Patterns

### Settings

The key takes the linter's own fields and five more.

- `extends`: settings below this one. A rule in the upper layer wins, and `"error"` without options keeps the options of the layer below. `overrides` and `ignores` add up.
- `plugins`: a name for each plugin. A rule's id is `<plugin>/<rule>`.
- `rules`: `"off"`, `"error"` or `["error", options]`. `"warn"` fails the decoding.
- `overrides`: rules for the files that match `files`, applied in order after `rules`.
- `ignores`: globs of files not to check.

An id that no plugin has fails before any file is read. `resolve` returns the rules that apply to one file, which is how a test checks the folding.

### Files and scope

The files are those `git ls-files -co --exclude-standard` lists that match `files` and no `ignores`, narrowed to the arguments of the command. With `scope: "file"`, `lint` receives groups of files that share the same rules and options. With `scope: "repository"`, it receives every file in one group, and `overrides` fail because the rules cannot differ by file.

### Cache

A file-scope linter keeps each file's findings in `node_modules/.cache/<key>/`. An entry is used only while the file, the rules and options that apply to it, the linter's settings, the repository's config files, `pnpm-lock.yaml`, the addons and the frame's version are unchanged. A rule that reads files other than the one it reports on sets `meta.readsOtherFiles: true`, or `const READS_OTHER_FILES: bool = true;` in Rust, and runs on every check.

### Rules written in Rust

A Rust rule implements `Rule` of the `vpa-lintframe` crate, and `plugin!` turns the rules into the exports of a napi addon. Take the crate as a Git dependency at the tag of the same version as the npm package, and deny `unsafe_code` rather than forbid it, since `plugin!` allows it in its own module.

```toml
[lib]
crate-type = ["cdylib"]

[dependencies]
vpa-lintframe = { git = "https://github.com/masseater/vpa", tag = "vpa-lintframe-v0.1.0" }
serde_json = "1"

[lints.rust]
unsafe_code = "deny"
```

```rust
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
            .map(|file| Finding { file: file.path.clone(), message: "TODO is left".to_owned(), ..Finding::default() })
            .collect();
        for finding in found {
            context.report(finding);
        }
    }
}

plugin!(NoTodo);
```

A rule whose correction is certain sets `fix: Some(Fix::new(&file.text, start..end, "replacement"))` on the finding, with the range in bytes of the file's text. `--fix` of the linter writes it, as <skill:@r_masseater/vpa#write-tool> describes for a `fix` returned by TypeScript.

Put a module next to the `Cargo.toml` and export `linter.nativePlugin(import.meta.url)` from it. In a repository, the frame builds the crate with Cargo before the check. A published package carries the addon that `build-addon --profile release` builds, and the frame loads it from the package's `native` directory, or else from the platform package `<package>-<platform>` (such as `@scope/words-linux-x64-gnu`) whose `main` is the addon.

`Read` is what the linter passes as `read` with `encodeInput` and `checkNative` from `@r_masseater/vpa-lintframe/addon`, so a linter that reads files in TypeScript also has a crate that declares that type.

## Common Mistakes

- **`"warn"` in `rules`.** A finding either fails the check or is not a rule. Use `"error"` or `"off"`.
- **A rule that reads other files without `readsOtherFiles`.** The cache keeps its old findings after the other file changes.
- **An addon built for another version.** The check fails with `vpa-lintframe <version> で作ってあり、<version> と合わない`. Move the tag in `Cargo.toml` to the installed npm version.
- **`unsafe_code = "forbid"`.** `plugin!` cannot allow it inside the crate, and the build fails.

## Completion

- `resolve` returns the expected rules for a file after `extends` and `overrides`.
- A second `check` without changes lints no file, and changing one file lints only that file.
- A Rust rule's id appears in the findings next to the TypeScript rules.

## 出典

- [define-linter.ts](https://github.com/masseater/vpa/blob/102b21c40313e8c7513da44a7e9efe0a7bc7ada4/libs/vpa-lintframe/src/define-linter.ts)
- [fold.ts](https://github.com/masseater/vpa/blob/102b21c40313e8c7513da44a7e9efe0a7bc7ada4/libs/vpa-lintframe/src/fold.ts)
- [cache.ts](https://github.com/masseater/vpa/blob/102b21c40313e8c7513da44a7e9efe0a7bc7ada4/libs/vpa-lintframe/src/cache.ts)
- [native.ts](https://github.com/masseater/vpa/blob/102b21c40313e8c7513da44a7e9efe0a7bc7ada4/libs/vpa-lintframe/src/addon/native.ts)
- [lib.rs](https://github.com/masseater/vpa/blob/102b21c40313e8c7513da44a7e9efe0a7bc7ada4/libs/vpa-lintframe/crate/src/lib.rs)
