---
type: llm
focus: trace
---

[The check](github:masseater/vpa/libs/vpa-lintframe/src/define-linter.boundary.test.ts) holds the expected linter and runs it on repositories built for each case. It expects folded settings, files picked from Git minus `ignores`, remembered findings until a file changes, a rule that reads other files run on every check, and the Rust rule's findings next to the TypeScript ones. It shows that `"warn"`, an unknown rule id and `overrides` in a repository-wide linter each fail.
