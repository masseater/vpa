# textlint settings

The `textlint` section takes the fields of a `.textlintrc` plus the keys below. vpa-textlint loads rules, filters and plugins named as strings from the repository's `node_modules`, so a rule like `"preset-ja-technical-writing": true` needs `textlint-rule-preset-ja-technical-writing` installed in the repository.

## Turn a module on by name

`presets`, `filterModules` and `pluginModules` take the module itself instead of a package name. Each only registers the module: it runs when the same name is also turned on under `rules`, `filters` or `plugins`, at the top level or in an entry of `sources`. A module that none of them names fails the run, and `false` keeps it off.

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
- A plugin from `pluginModules` parses its extensions before the built-in Markdown and text plugins.
- `reportUnusedDirectives: true` reports each `textlint-disable` comment that hides no message as `unused-directive`. It needs textlint-filter-rule-comments turned on in `filters`, registered as the module `comments` or named by its package. When neither the top level nor an entry of `sources` has a filter of that name, the run fails. When several entries lint one file, a comment is unused only if it hides nothing in all of them.

## Lint files other than Markdown

The top-level settings apply only to `*.md` files, which are linted when the top level turns on a rule. Each entry of `sources` lists globs in `files` and its own `rules`, `filters` and `plugins`; it shares only `presets`, `filterModules`, `pluginModules` and `reportUnusedDirectives` with the top level. `ignores` applies only to the Markdown files. Globs are Git pathspecs with `**`, so write one glob for each case instead of braces.

```ts
import { defineConfig } from "@r_masseater/vpa";
import "@r_masseater/vpa-textlint";

export default defineConfig({
  textlint: {
    rules: { "no-todo": true },
    sources: [{ files: ["docs/**/*.txt"], rules: { "no-todo": true } }],
  },
});
```

The run fails when an entry turns on no rule, and when one of its globs matches no file that Git lists. A file that its entry cannot lint is a finding: `no-plugin` when no plugin reads its extension, `not-utf-8` when its text cannot be decoded.

`--fix` rewrites only files whose own text the rules read. A finding in a text that a plugin made, such as the comments of a source file, has no fix.
