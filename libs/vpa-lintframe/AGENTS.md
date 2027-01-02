# @r_masseater/vpa-lintframe

This workspace is the frame that every linter built on vpa shares: the settings vocabulary and how its layers fold, the files a linter checks, the cache of findings under `node_modules/.cache/<key>/`, and the Rust addons that hold rules. A linter decides only how it reads a file and what its rules receive.

The Rust crate in `crate/` is the other half of `src/addon/`. Change the input a rule receives, the findings it returns or the functions `plugin!` exports on both sides together, and keep the version check in `vpaLintframeVersion` reading this workspace's `package.json`. Linter crates take the crate as a Git dependency at the tag that `msch publish` writes for each release, so the crate is not in the npm package.

The frame loads an addon built for any release of the installed minor, because linters ask for `~` of the version they were built with. An addon and an npm package of one minor therefore meet in every combination. Commit a change to what passes between them as breaking (`!`), the spans and the functions of `plugin!` included, so that the minor goes up.

An addon that a linter calls through `callAddon` writes `vpa_lintframe::telemetry!();` once, with the feature `telemetry`. The macro exports `startSpans` and `takeSpans`, and `callAddon` puts the `tracing` spans of level info and above that the call opened under its own span. `checkNative` does the same for a rule plugin that writes the macro, under one span for each plugin it runs. The addon sends nothing itself. Change the JSON in `crate/src/telemetry.rs` and the schema in `src/addon/trace.ts` together.

Keep the cache without a switch to turn it off. A rule that reads files other than the one it reports on sets `meta.readsOtherFiles` and runs on every check, unless `lint` returns in `reads` what it looked at.

`src/languages/`, `src/tree/` and the feature `tree` of the crate are the part for linters that walk a syntax tree. They know no language: a language is a parser that implements `Language`, and `test-languages/` holds one of tree-sitter, one of oxc and one written by hand. Nothing in them may import `src/readers/`, `src/treelint/` or `crate/src/languages/`. `src/tree/view.ts` mirrors `crate/src/tree/transfer.rs`, so change both together as a breaking change. Keep the form of the rules that of Oxlint, and add no comment that turns a rule off: change the rule so that it reports only what is wrong. An option of a rule states a fact the rule can check, never a list of places to skip, with or without a reason.

JSON, YAML and Markdown are languages like any other, used by treelint, `y8` and `fu4`:

- `crate/src/languages/` holds the readers, each behind its feature. Keep napi and every rule out of it. The YAML reader started as saphyr-parser: its license is in `LICENSE`, and the release it was last compared with is under `upstream` in `package.json`.
- `native/node/` is the addon with the three languages, and the npm package carries it for every target. Build it with `vp run native`. The tests depend on that task.
- `src/readers/languages.ts` lists the kinds of nodes that the crate declares with `kinds!`. Change both sides together as a breaking change. A table that differs fails every check.
- `src/treelint/` is the linter, and `src/treelint/dependencies/` a plugin like any other, which imports nothing of the linter but `definePlugin` and the tree helpers.
