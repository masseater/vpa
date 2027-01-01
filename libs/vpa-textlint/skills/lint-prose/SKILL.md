---
name: lint-prose
description: Use when a Vite+ repository must lint Markdown or other prose with textlint configured in the textlint key of vite.config.ts, through @r_masseater/vpa-textlint, including presets, filters and plugins passed as modules, text files other than Markdown, and reporting textlint-disable comments that hide nothing. Also use when moving a .textlintrc or .textlintignore into vite.config.ts.
---

# lint-prose

`vpa-textlint` lints the `*.md` files that Git lists, tracked or untracked and not ignored, minus `ignores`, with the textlint config in the `textlint` key. Rules named as strings load from the repository's `node_modules`.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Install the tool and the rules.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-textlint textlint-rule-preset-ja-technical-writing
   ```

2. Add the settings and the task.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import { textlint } from "@r_masseater/vpa-textlint";

   export default defineConfig({
     textlint: {
       ignores: ["CHANGELOG.md"],
       rules: { "preset-ja-technical-writing": true },
     },
     run: {
       tasks: {
         textlint: textlint().task,
         verify: { command: [], dependsOn: ["textlint"] },
       },
     },
   });
   ```

3. Delete `.textlintrc*`, `.textlintignore` and the `textlint` field of `package.json`.

## Core Patterns

### Modules, other files and unused directives

Before adding `presets`, `filterModules`, `pluginModules`, `sources` or `reportUnusedDirectives`, read [textlint settings](references/textlint.md): a module given there must also be turned on by name, and `sources` entries do not inherit `rules`.

## Common Mistakes

- **No rule turned on.** A key without `rules` runs 0 rules, which fails the run.
- **Rules from a package that is not installed.** textlint fails to load the rule; install it in the repository.

## Completion

- `vp run textlint` prints the summary line with the number of files and rules and passes. `vp exec vpa-textlint docs` checks only the files under `docs`, with the same rules. A path that leads to no file to lint, such as one that `ignores` leaves out, fails the run and is named.
- A sentence that breaks a rule on purpose is reported with its file, line and rule.

## 出典

- [textlint.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-textlint/src/textlint.ts)
- [text-checks.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-textlint/src/text-checks.ts)
- [settings.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-textlint/src/settings.ts)
- [unused-directives.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-textlint/src/unused-directives.ts)
