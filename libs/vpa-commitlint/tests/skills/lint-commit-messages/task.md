# Task: commit types from vite.config.ts

The repository allows only the commit types `feat` and `fix`. Configure `commitlint` in `vite.config.ts` so that `vpa-commitlint` accepts `feat: add a check`, rejects `chore: tidy` naming the rule it breaks, and ignores the comment lines Git adds to the message file.

## Check

[The check](../../../src/commitlint.boundary.test.ts) lints each message with the expected settings in a new repository. It expects no finding for the `feat` message, a `type-enum` finding for the `chore` message, and no finding for a message whose body is only a Git comment when the config requires an empty body.
