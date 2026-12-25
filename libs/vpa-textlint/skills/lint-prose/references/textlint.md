# textlint settings

The `textlint` section takes `rules` and `filters` as a `.textlintrc` does, and the keys below. It takes no `plugins`, because the tool lints only Markdown. vpa-textlint loads each rule and filter that is named without a module from the repository's `node_modules`, so a rule like `"preset-ja-technical-writing": true` needs `textlint-rule-preset-ja-technical-writing` installed in the repository.

## Turn a module on by name

`presets` and `filterModules` take the module itself instead of a package name. Each only registers the module: it runs when the same name is also turned on under `rules` or `filters`. A module that is not named there fails the run, and `false` keeps it off.

```ts
import { defineConfig } from "@r_masseater/vpa";
import commentsFilter from "textlint-filter-rule-comments";
import technicalWriting from "textlint-rule-preset-ja-technical-writing";
import "@r_masseater/vpa-textlint";

export default defineConfig({
  textlint: {
    presets: { "preset-ja-technical-writing": technicalWriting },
    rules: { "preset-ja-technical-writing": { "sentence-length": { max: 120 } } },
    filterModules: { comments: commentsFilter },
    filters: { comments: true },
    reportUnusedDirectives: true,
  },
});
```

- Options of a preset go under its name in `rules`, keyed by the rule inside the preset. `false` turns a rule off, and `true` turns on a rule that the preset has off. A rule that the preset does not have fails the run.
- `reportUnusedDirectives: true` reports each `textlint-disable` comment that hides no message as `unused-directive`. It needs textlint-filter-rule-comments turned on in `filters`, registered as the module `comments` or named by its package. Under any other name its comments are never reported.

## Leave files out

`ignores` lists globs of the Markdown files that are not linted. They are Git pathspecs with `**`, so write one glob for each case instead of braces. A glob with a leading `!` fails the run, because an ignored file cannot be taken back.

A Markdown file that is not UTF-8 is not left out in silence: it is reported as `not-utf-8`.
