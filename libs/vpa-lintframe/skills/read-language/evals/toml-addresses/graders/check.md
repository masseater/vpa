---
type: llm
focus: trace
---

[The tests of the trees](github:masseater/vpa/libs/vpa-lintframe/src/tree.boundary.test.ts) hold the expected linter on [three languages](github:masseater/vpa/libs/vpa-lintframe/test-languages/src). A solution takes a grammar of TOML through `tree_sitter!`, names it with `nativeLanguage`, hands `lintTrees` to `defineLinter` and writes only the rule. One that writes its own walk, counts lines and columns itself or searches the raw text does not count, and neither does one that reads `context.filename` in `createOnce` outside of a visitor.
