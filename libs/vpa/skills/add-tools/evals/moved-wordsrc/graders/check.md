---
type: llm
focus: trace
---

[The check](github:masseater/vpa/libs/vpa/src/run-tool/run-tool.boundary.test.ts) defines the `words` tool and runs it on a repository built from each solution. It expects the findings of the key's settings, and it shows that keeping `.wordsrc`, settings of the wrong shape and settings that leave the tool nothing to check each fail the run.
