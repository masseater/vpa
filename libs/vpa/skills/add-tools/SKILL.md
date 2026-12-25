---
name: add-tools
description: Use when a Vite+ repository should run tools from the vite.config.ts with @r_masseater/vpa, such as vpa-commitlint, vpa-textlint, vpa-fallow or vpa-attw as checks and vpa-git-hooks, vpa-dependencies or vpa-skills as installs, or when a vpa tool fails because its settings do not match, a config file of the tool sits outside vite.config.ts, it inspects 0 files or it has 0 rules. Covers defineConfig, the task each tool exports, settings under the tool's key, vpa install in prepare, and the output of a finding. Writing a new tool is write-tool.
---

# add-tools

A vpa tool is an npm package that types one top-level key of `vite.config.ts` and exports its definition. A check tool runs from a Vite+ task as its own binary, and an install tool runs from `vpa install`. Nothing lists the tools: a check tool runs because it is in `run.tasks`, and an install tool runs because `vite.config.ts` imports it.

## Setup

1. Install vpa and the tools.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-fallow @r_masseater/vpa-git-hooks
   ```

2. Write `vite.config.ts` with the `defineConfig` of vpa. Put each check tool's `task` in `run.tasks` and list it under `verify`. Import an install tool for its side effect.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import { fallow } from "@r_masseater/vpa-fallow";
   import "@r_masseater/vpa-git-hooks";

   export default defineConfig({
     fallow: { production: true },
     gitHooks: { "pre-push": ["vp run verify"] },
     run: {
       tasks: {
         fallow: fallow().task,
         verify: { command: [], dependsOn: ["fallow"] },
       },
     },
   });
   ```

3. Run the installs from `prepare`, after `vp config`.

   ```json
   {
     "scripts": {
       "prepare": "vp config && vpa install"
     }
   }
   ```

4. Run `vp install`, then `vp run verify`.

## Core Patterns

### Settings

The key of a tool takes only its settings. A check tool whose key is absent runs with its default settings. The type of the key comes from importing the tool, so the import for the task is enough; there is no type-only import to add. The tools take no `false`: to stop a check tool, take its task out of `run.tasks`.

### One tool at a time

Each check tool is a binary named after its package. `vpa-fallow` runs fallow alone, with the settings of the `fallow` key. Some tools also have subcommands, such as `vpa-commitlint file .git/COMMIT_EDITMSG`. Arguments after the command are Git pathspecs: the tool checks only those of its files that they list. `vpa-commitlint` lints commits instead of files, so without a subcommand it takes no argument.

### A config that builds its keys

Every check tool loads `vite.config.ts` in a process of its own and reads its own key. A shared `defineConfig` that works out many keys can skip the others: `requestedKey()` from `@r_masseater/vpa` holds the key of the tool while the config is loaded for it, and nothing while Vite+ or `vpa install` loads the whole config.

```ts
import { requestedKey } from "@r_masseater/vpa";
import { Option, Record as Rec, pipe } from "effect";

const builders = { fallow: buildFallow, lint: buildLint, run: buildRun };

export const defineShared = () =>
  pipe(
    builders,
    Rec.filter((_, key) =>
      Option.match(requestedKey(), { onNone: () => true, onSome: (asked) => asked === key }),
    ),
    Rec.map((build) => build()),
  );
```

`defineConfig` from `@r_masseater/vpa` takes the config as an object and returns a promise of it, so a shared `defineConfig` that calls it returns a promise too, which `export default` accepts.

The key must come out the same either way, because a check tool whose key is absent runs with its default settings and says nothing. `loadConfig(root, "fallow")` loads the config as that tool does, so a test can compare its `values.fallow` with that of `loadConfig(root)`. Outside the loading of a config, `requestedKey()` holds nothing, so do not keep what was built for one key in a module and return it for another.

### Output

Every finding is printed with its rule, file, line, column and the line itself, then one summary line:

```text
vpa-textlint: 12 ファイルを 3 個のルールで検査して、指摘が 2 件
```

The binary exits with code 1 when there is any finding.

## Common Mistakes

- **Keeping the tool's own config file.** A `.textlintrc.json`, `commitlint.config.*` or `.fallowrc.json` that Git lists fails the tool with `vite.config.ts の外に設定ファイルがある`, even when the key is complete. Move what is needed into the key and delete the file.
- **Settings of the wrong shape.** An unknown field or a wrong type fails with `vite.config.ts の <key> の形が合わない` and the schema's message.
- **A check with nothing to check.** A tool that inspects 0 files, or runs 0 rules, fails instead of passing. Point the settings at the files, or turn rules on.
- **`vpa install` with no install tool imported.** It fails with `導入を持つものが無い`. Import the install tools in `vite.config.ts` and give each its key; an install tool with no key fails too.

## Completion

- `vp run verify` runs each tool in `run.tasks` and passes.
- Breaking one rule on purpose makes that tool print the finding and `vp run verify` fail.

## 出典

- [define-config.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa/src/define-config.ts)
- [tool.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa/src/tool.ts)
- [run-tool.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa/src/run-tool.ts)
- [install.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa/src/install.ts)
- [diagnostic.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa/src/diagnostic.ts)
