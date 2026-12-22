---
name: lint-commit-messages
description: Use when a Vite+ repository must lint its commit messages with commitlint configured in the commitlint key of vite.config.ts, through @r_masseater/vpa-commitlint, either over the commits after the default branch in CI or for one message in the commit-msg hook. Also use when moving a commitlint.config or .commitlintrc file into vite.config.ts, or when vpa-commitlint reads the wrong range of commits.
---

# lint-commit-messages

`vpa-commitlint` lints commit messages with the commitlint config in the `commitlint` key. Without a subcommand it lints every commit after the default branch; `file` lints a message file and `message` a message given as an argument.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Install the tool and a shared config if you extend one.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-commitlint @commitlint/config-conventional
   ```

2. Add the settings and the task.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import { commitlint } from "@r_masseater/vpa-commitlint";

   export default defineConfig({
     commitlint: { extends: ["@commitlint/config-conventional"] },
     run: {
       tasks: {
         commitlint: { ...commitlint().task, cache: false },
         verify: { command: [], dependsOn: ["commitlint"] },
       },
     },
   });
   ```

3. Delete `commitlint.config.*`, `.commitlintrc*` and the `commitlint` field of `package.json`.

4. Run `vp run commitlint`.

## Core Patterns

### The range of commits

The commits after `VPA_BASE` when it is set, otherwise after the first of `origin/HEAD`, `origin/main` and `origin/master` that exists. Without any of them every commit of the history is linted, so an old commit that breaks a new rule fails the run.

```sh
VPA_BASE=origin/release vp run commitlint
```

### In the commit-msg hook

```ts
gitHooks: { "commit-msg": ['vpa-commitlint file "\$1"'] }
```

## Common Mistakes

- **Caching the task.** The range reads Git history outside the task's inputs; set `cache: false` so Vite+ does not replay an old result.
- **Keeping the old config file.** commitlint would merge it under the key; vpa refuses it instead.

## Completion

- `vp run commitlint` passes on the current history.
- `vpa-commitlint message "no type"` reports `type-empty` when the config requires a type.

## 出典

- [index.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-commitlint/src/index.ts)
- [commands.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-commitlint/src/commands.ts)
- [range.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-commitlint/src/range.ts)
- [commitlint.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-commitlint/src/commitlint.ts)
