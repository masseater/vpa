---
type: llm
focus: trace
---

[The check](github:masseater/vpa/libs/vpa-attw/src/attw-check.boundary.test.ts) packs fixture packages from a new repository and checks them. It expects no finding when `types` points at the shipped `.d.mts`, a finding for each entry point whose types file is missing, and no finding of a kind that `ignoreProblems` names.
