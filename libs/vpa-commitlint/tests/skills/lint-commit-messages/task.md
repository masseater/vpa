# Task: commit types from vite.config.ts

The repository allows only the commit types `feat` and `fix`. Configure `commitlint` in `vite.config.ts` so that `vpa-commitlint` accepts `feat: add a check`, rejects `chore: tidy` naming the rule it breaks, and does not take the comment lines that Git adds in an editor for a part of the message.

## Check

[The check](../../../src/commitlint.boundary.test.ts) lints each message with the expected settings in a new repository. It expects no finding for the `feat` message and a `type-enum` finding for the `chore` message. [A second check](../../../src/message-file.boundary.test.ts) commits messages with and without an editor and expects the text that is linted to be the message that Git stores.
