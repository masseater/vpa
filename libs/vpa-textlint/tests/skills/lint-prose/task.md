# Task: prose rules from vite.config.ts

The repository lints its Markdown with textlint and keeps the rules in `.textlintrc.json`. Move them into the `textlint` key of `vite.config.ts`, with presets and filters given as modules, so that a sentence that breaks a rule is reported with its file, line and rule.

## Check

[The check](../../../src/text-checks.boundary.test.ts) lints fixture Markdown with each configuration. It expects a finding for the broken sentence and none for clean files, runs preset rules and skips the ones turned off, and reports a disable comment that hides no message.
