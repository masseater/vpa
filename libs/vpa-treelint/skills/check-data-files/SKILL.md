---
name: check-data-files
description: Use when a repository must check what stands in its JSON, JSON with comments, YAML or Markdown files, such as a value that wrangler.jsonc must have, a key that a workflow must not use or a heading that a document needs, or must ban packages, ask for exact versions or compare versions across the package.json files of a pnpm workspace; or when treelint reports treelint/syntax. Covers writing a rule with defineRule from @r_masseater/vpa-treelint, its plugins in vite.config.ts and the dependencies plugin. Not for TypeScript files, which Oxlint checks.
---

# check-data-files

A check of a data file that searches its text finds what stands in a comment and misses what is quoted another way. treelint reads the file first, and a rule asks the tree.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

Put the rules in the `treelint` key of `vite.config.ts` and the task `treelint().task` under `verify`, as in [the usage](../../README.md). `rules`, `overrides`, `ignores` and `extends` work as in every linter on the frame.

## Core Patterns

### Write a rule

```ts
import { definePlugin, defineRule } from "@r_masseater/vpa-treelint";
import { contentOf, fieldIn } from "@r_masseater/vpa-treelint/tree";
import { Option, pipe } from "effect";

const compatibilityDate = defineRule({
  meta: { description: "A Worker gives its compatibility date" },
  reads: "data",
  create: ({ root, report }) => ({
    document: () => {
      const date = pipe(contentOf(root), Option.flatMap(fieldIn("compatibility_date")));
      if (Option.isNone(date)) {
        report({ message: "Give a compatibility_date" });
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

- `reads` chooses the tree. `"data"` is for JSON and YAML, `"markdown"` for Markdown, and a rule runs only on the files of its tree.
- `create` returns functions by node type. treelint calls `pair` on the way into a pair and `"pair:exit"` on the way out, and the type completes the names.
- `report` takes the message, the `node` that it is about, and a `fix` of `start`, `end` and `text`.
- `options` takes a `Schema.Struct`, and `context.options` holds the decoded value.

### Read a value

`contentOf(root)` is the value of the first document of the file, `fieldIn(name)` the value under a key, `pairsIn` the keys with their values, and `scalarIn` the text of a scalar. They follow YAML aliases. A scalar also has `data.style`, which tells `1` from `"1"`.

### Compare files

A rule with `readsOtherFiles: true` in its `meta` calls `context.filesIn(globs)` and gets the trees of the other files, which treelint reads once for all rules.

### Check dependencies

The rules of `dependencies()` look at the root and at the workspaces in `packages` of `pnpm-workspace.yaml`.

- `dependencies/banned` takes `dependencies`, the globs of banned names under the reason, and `allowed`, which lets `workspaces` have `dependencies` again, in some `fields` only or only `beside` another package.
- `dependencies/exact` takes `workspaces`, the globs of directories whose `dependencies` must be exact versions, under the reason.
- `dependencies/same-specifier` wants one specifier for a package in every workspace. Give it the workspaces of `dependencies/exact` as `exactWorkspaces`.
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
