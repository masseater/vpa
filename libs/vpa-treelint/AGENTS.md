# @r_masseater/vpa-treelint

This workspace holds the languages JSON, YAML and Markdown for the trees of `vpa-lintframe`, and the linter that runs rules on them.

- `crate/` holds the readers and nothing else. `y8` and `fu4` take it as a Git dependency at the tag that `msch publish` writes for each release, so it is not in the npm package. Keep napi and every rule out of it, and put each language behind its feature. What is not about one of these languages belongs in `vpa-lintframe`.
- `native/node/` is the addon with the three languages. Build it with `vp run native`. The tests depend on that task.
- `src/tree/languages.ts` lists the kinds of nodes that the crate declares with `kinds!`. Change both sides together as a breaking change. A table that differs fails every check.
- `src/dependencies/` is a plugin like any other. It imports nothing of the linter but `definePlugin` and the tree helpers.
- The YAML reader started as saphyr-parser. Its license is in `LICENSE`, and the release it was last compared with is under `upstream` in `package.json`.
- A finding has no switch in the file it is about. Do not add a comment that turns a rule off: change the rule so that it reports only what is wrong. An option of a rule states a fact the rule can check, never a list of places to skip, with or without a reason.
