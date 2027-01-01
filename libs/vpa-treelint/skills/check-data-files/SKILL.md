---
name: check-data-files
description: Use when a repository must check what stands in its JSON, JSON with comments, YAML or Markdown files, such as a value that wrangler.jsonc must have, a key that a workflow must not use or a heading that a document needs, or must ban packages, ask for exact versions or compare versions across the package.json files of a pnpm workspace; or when treelint reports treelint/syntax. Covers the json, yaml and markdown languages for defineRule, its plugins in vite.config.ts and the dependencies plugin. Not for TypeScript files, which Oxlint checks, and not for adding a language.
---

# check-data-files

A check of a data file that searches its text finds what stands in a comment and misses what is quoted another way. treelint reads the file first, and a rule asks the tree.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

Put the rules in the `treelint` key of `vite.config.ts` and the task `treelint().task` under `verify`, as in [the usage](../../README.md). A package with rules also takes `@r_masseater/vpa-lintframe` as a dependency. `rules`, `overrides`, `ignores` and `extends` work as in every linter on the frame.

## Core Patterns

### Write a rule

```ts
import { defineRule } from "@r_masseater/vpa-lintframe/tree";
import { definePlugin } from "@r_masseater/vpa-treelint";
import { contentOf, fieldIn, json } from "@r_masseater/vpa-treelint/tree";
import { Option, pipe } from "effect";

const compatibilityDate = defineRule({
  meta: { description: "A Worker gives its compatibility date" },
  language: json(),
  createOnce: (context) => ({
    document: (document) => {
      const date = pipe(contentOf(document), Option.flatMap(fieldIn("compatibility_date")));
      if (Option.isNone(date)) {
        context.report({ message: "Give a compatibility_date" });
      }
    },
  }),
});

export const workers = definePlugin({ rules: { "compatibility-date": compatibilityDate } });
```

```ts
export default defineConfig({
  treelint: {
    plugins: { workers },
    overrides: [{ files: ["**/wrangler.jsonc"], rules: { "workers/compatibility-date": "error" } }],
  },
});
```

- `language` takes `json()`, `yaml()`, both in a list, or `markdown()`, and a rule runs only on the files of its languages. JSON and YAML have the same kinds of nodes.
- `createOnce` returns functions by node type, and `context` holds the open file while they run. treelint calls `pair` on the way into a pair and `"pair:exit"` on the way out, and the type completes the names.
- `report` takes the message, the `node` that it is about, and a `fix` that gets a `fixer`, as <skill:@r_masseater/vpa-lintframe#read-language> describes.
- `options` takes a `Schema.Struct`, and `context.options` holds the decoded value.

### Read a value

`contentOf(context.sourceCode.ast)` is the value of the first document of the file, `fieldIn(name)` the value under a key, `pairsIn` the keys with their values, and `scalarIn` the text of a scalar. They follow YAML aliases. A scalar also has `data.style`, which tells `1` from `"1"`.

### Compare files

A rule with `readsOtherFiles: true` in its `meta` calls `context.filesIn(globs)` and gets the other files, each with its `sourceCode.ast`, which treelint reads once for all rules.

### Check dependencies

The rules of `dependencies()` look at the root and at the workspaces in `packages` of `pnpm-workspace.yaml`.

- `dependencies/banned` takes `bans`: under each reason the globs of `packages`, and where the ban depends on a fact, the `fields` it holds for or the packages that lift it with `unlessBeside`. There is no list of exceptions. When a workspace needs a banned package, change the ban so that it says what is really wrong.
- `dependencies/versions` wants one specifier for a package in every workspace. The workspaces under `exact` pin their `dependencies` to exact versions instead.
- `dependencies/peer-ranges` wants the peer ranges for a package to intersect.

## Common Mistakes

- **Reading another file with `node:fs`.** treelint then does not notice that the file changed and keeps the old findings. Use `filesIn`.
- **Comparing `node.type` of a key with a string.** In YAML a key can be an alias or a mapping. Use `scalarIn` or `pairsIn`.
- **Counting on a repaired file.** treelint reports a file that it cannot read as `treelint/syntax` and runs no rule on it. Comments and trailing commas are fine in every JSON file.

## Completion

- The rule reports a file that breaks it, at the right line, and stays silent on one that does not.
- `vp run verify` passes.

## 出典

- [the concepts and the usage](../../README.md)
