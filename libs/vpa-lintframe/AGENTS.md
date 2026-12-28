# @r_masseater/vpa-lintframe

This workspace is the frame that every linter built on vpa shares: the settings vocabulary and how its layers fold, the files a linter checks, the cache of findings under `node_modules/.cache/<key>/`, and the Rust addons that hold rules. A linter decides only how it reads a file and what its rules receive.

The Rust crate in `crate/` is the other half of `src/addon/`. Change the input a rule receives, the findings it returns or the functions `plugin!` exports on both sides together, and keep the version check in `vpaLintframeVersion` reading this workspace's `package.json`. Linter crates take the crate as a Git dependency at the tag that `msch publish` writes for each release, so the crate is not in the npm package.

The Blood package in `blood/` is the same half for rules written in Blood: it answers through the C bridge in `blood/napi.c`, which reports the protocol `blood-2` in place of a version because a Blood build cannot read `package.json`. Change it together with the crate, and raise the number of `blood-2` in `napi.c` and `src/addon/native.ts` together when its input or output changes. `test-plugin-blood/` mirrors `test-plugin/`, and the native tests run on both.

An addon that a linter calls through `callAddon` writes `vpa_lintframe::telemetry!();` once, with the feature `telemetry`. The macro exports `startSpans` and `takeSpans`, and `callAddon` puts the `tracing` spans of level info and above that the call opened under its own span. `checkNative` does the same for a rule plugin that writes the macro, under one span for each plugin it runs. The addon sends nothing itself. Change the JSON in `crate/src/telemetry.rs` and the schema in `src/addon/trace.ts` together.

Keep the cache without a switch to turn it off. A rule that reads files other than the one it reports on sets `meta.readsOtherFiles` and runs on every check.
