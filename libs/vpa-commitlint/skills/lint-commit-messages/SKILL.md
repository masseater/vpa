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
         commitlint: commitlint().task,
         verify: { command: [], dependsOn: ["commitlint"] },
       },
     },
   });
   ```

3. Delete `commitlint.config.*`, `.commitlintrc*` and the `commitlint` field of `package.json`.

4. Run `vp run commitlint`.

## Core Patterns

### The range of commits

Every commit that `HEAD` has and the base lacks, commits of merged branches included. The base is `VPA_BASE` when it is set, otherwise the first of `origin/HEAD`, `origin/main` and `origin/master` that exists. Without any of them, or when `VPA_BASE` is all zeros as for a branch that is pushed for the first time, every commit of the history is linted, so an old commit that breaks a new rule fails the run.

```sh
VPA_BASE=origin/release vp run commitlint
```

In CI on a push to the default branch, `origin/main` is already the pushed commit. Set `VPA_BASE` to the commit before the push, `${{ github.event.before }}` in GitHub Actions, or nothing is linted.

The run fails when it cannot see every commit of the range: when the clone lacks `VPA_BASE`, or is shallow and ends inside the range. `git fetch --unshallow origin` brings the rest; `actions/checkout` does so with `fetch-depth: 0`.

### In the commit-msg hook

```ts
gitHooks: { "commit-msg": ['vpa-commitlint file "\$1"'] }
```

`file` lints the message that Git will store. Git drops the lines that begin with `#` only when it opened an editor for the message, so `git commit -m "# title"` is linted, and refused, as `# title`.

## Common Mistakes

- **Writing the command of the task yourself.** `commitlint().task` turns the cache off, because Git history is no input of a task: a cached task replays the old result after a new commit, and does not get `VPA_BASE`.
- **Leaving out `file` in the hook.** Without a subcommand the commits of the range are linted, not the message being written; vpa-commitlint refuses an argument there.
- **Keeping the old config file.** vpa refuses it. Only the `commitlint` key counts; a config file in a directory above the repository is not read.

## Completion

- `vp run commitlint` passes on the current history.
- `vpa-commitlint message "no type"` reports `type-empty` when the config requires a type.

## 出典

- [index.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-commitlint/src/index.ts)
- [commands.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-commitlint/src/commands.ts)
- [range.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-commitlint/src/range.ts)
- [commitlint.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-commitlint/src/commitlint.ts)
