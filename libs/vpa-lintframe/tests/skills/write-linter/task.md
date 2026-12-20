# Task: a linter of words in Markdown

Write a linter with vpa-lintframe that reports a word in Markdown files, with a rule that takes the word as an option and a second rule that reads other files. The key must take `extends`, `plugins`, `rules`, `overrides` and `ignores`, and a rule written in Rust must run from the same plugins.

## Check

[The check](../../../src/define-linter.boundary.test.ts) holds the expected linter and runs it on repositories built for each case. It expects folded settings, files picked from Git minus `ignores`, remembered findings until a file changes, a rule that reads other files run on every check, and the Rust rule's findings next to the TypeScript ones. It shows that `"warn"`, an unknown rule id and `overrides` in a repository-wide linter each fail.
