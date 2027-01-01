# @r_masseater/vpa-treelint

This workspace is the linter for files that are read into a syntax tree, and the reader that other linters build on.

- `crate/` holds everything that does not know a rule: the tree, the places in a file, the JSON, YAML and Markdown readers, the buffer that carries a tree to TypeScript and the check that a fix keeps the meaning of a file. `y8` and `fu4` take it as a Git dependency at the tag that `msch publish` writes for each release, so it is not in the npm package. Keep napi, vpa-lintframe and every rule out of it, and put each language behind its feature.
- `native/node/` is the addon that `src/read-trees/` calls. Build it with `vp run native`. The tests depend on that task.
- `src/tree/` reads the buffer back. The order of the keys of `dataOf` in `data.ts` and `markdown.ts` is the order of `Tag` in the crate, and `view.ts` mirrors `crate/src/transfer.rs`. Change both sides together as a breaking change, because the addon of another linter may be built from another release of the crate.
- `src/dependencies/` is a plugin like any other. It imports nothing of the linter but `defineRule`, `definePlugin` and the tree helpers.
- The YAML reader started as saphyr-parser. Its license is in `LICENSE`, and the release it was last compared with is under `upstream` in `package.json`.
- A finding has no switch in the file it is about. Do not add a comment that turns a rule off: change the rule so that it reports only what is wrong. An option of a rule states a fact the rule can check, never a list of places to skip, with or without a reason.
