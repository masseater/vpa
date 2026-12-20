# textlint settings

The `textlint` section takes the fields of a `.textlintrc` plus the keys below. vpa loads rules, filters and plugins named as strings from the repository's `node_modules`, so a rule like `"preset-ja-technical-writing": true` needs `textlint-rule-preset-ja-technical-writing` installed in the repository.

## Turn a module on by name

`presets`, `filterModules` and `pluginModules` take the module itself instead of a package name. Each only registers the module: it runs when the same name is also turned on under `rules`, `filters` or `plugins`. A module that is only registered runs nothing and reports nothing.

```ts
import type {} from "@r_masseater/vite-plus-adopt";
import commentsFilter from "textlint-filter-rule-comments";
import technicalWriting from "textlint-rule-preset-ja-technical-writing";
import { defineConfig } from "vite-plus";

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

- Options of a preset go under its name in `rules`, keyed by the rule inside the preset. A rule set to `false` there is turned off.
- A plugin from `pluginModules` parses its extensions before the built-in Markdown and text plugins.
- `reportUnusedDirectives: true` reports each `textlint-disable` comment that hides no message as `unused-directive`. It works only with a filter module registered in `filterModules` under the exact name `comments` and turned on in `filters`: vpa records what that filter hides, then lints each file with a disable comment a second time without filters. With the filter named as a package string instead, nothing is ever reported.

## Lint files other than Markdown

The top-level settings apply only to `*.md` files. Each entry of `sources` lists globs in `files` and its own `rules`, `filters` and `plugins`; it shares only `presets`, `filterModules`, `pluginModules` and `reportUnusedDirectives` with the top level. `ignores` applies only to the Markdown files.

```ts
import type {} from "@r_masseater/vite-plus-adopt";
import { defineConfig } from "vite-plus";

export default defineConfig({
  textlint: {
    rules: { "no-todo": true },
    sources: [{ files: ["docs/**/*.txt"], rules: { "no-todo": true } }],
  },
});
```

An entry without `rules` lints its files with no rules and passes. A glob that matches no file Git lists lints nothing and passes too, so check that the files you meant are tracked or untracked but not ignored.
