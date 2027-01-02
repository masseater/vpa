---
type: llm
focus: trace
---

A solution is the `treelint` key of the root `vite.config.ts` with a rule that reads the tree and the `dependencies/banned` rule, and its task under `verify`. [The tests of the linter](github:masseater/vpa/libs/vpa-lintframe/src/treelint/lint.boundary.test.ts) and [those of the dependency rules](github:masseater/vpa/libs/vpa-lintframe/src/treelint/dependencies/dependencies.boundary.test.ts) show what such rules report. A solution that searches the text of the files or adds a script of its own does not count.
