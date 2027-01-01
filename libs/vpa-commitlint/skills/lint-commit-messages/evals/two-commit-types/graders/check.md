---
type: llm
focus: trace
---

[The check](github:masseater/vpa/libs/vpa-commitlint/src/commitlint.boundary.test.ts) lints each message with the expected settings in a new repository. It expects no finding for the `feat` message and a `type-enum` finding for the `chore` message. [A second check](github:masseater/vpa/libs/vpa-commitlint/src/read-commits/message-file.boundary.test.ts) commits messages with and without an editor and expects the text that is linted to be the message that Git stores.
