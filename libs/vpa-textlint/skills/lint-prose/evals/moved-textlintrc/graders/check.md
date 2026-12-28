---
type: llm
focus: trace
---

[The check](github:masseater/vpa/libs/vpa-textlint/src/text-checks.boundary.test.ts) lints fixture Markdown with each configuration. It expects a finding for the broken sentence and none for clean files, runs preset rules and skips the ones turned off, and reports a disable comment that hides no message.
