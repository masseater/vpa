---
type: llm
focus: trace
---

[The check](github:masseater/vpa/libs/vpa/src/run-tool/run-tool.boundary.test.ts) holds the expected tool and runs it with `checkTool` on repositories built for each case. It expects one finding for `bad` and none for the other word, and it shows that a repository that still lists `.wordsrc` fails because the tool names it in `ownConfigFiles`.
