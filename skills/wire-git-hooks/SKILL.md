---
name: wire-git-hooks
description: Use when a Vite+ repository that uses @r_masseater/vite-plus-adopt needs Git hooks declared in vite.config.ts, such as scanning staged changes for secrets before a commit, linting the commit message, or checking and merging before a push, and when a hook listed there never runs, runs stale commands, or a push stops after vpa merged the default branch. The checks the hooks call are configured with the configure-checks skill.
---

# wire-git-hooks

`gitHooks` in `vite.config.ts` lists shell commands per Git hook. `vpa --prepare` writes each list to `.vite-hooks/<hook>`, removes the hooks it wrote earlier that the section no longer lists, and keeps them out of Git through a block in `.git/info/exclude`. Vite+ runs the files: `vp config` points Git at its dispatcher in `.vite-hooks/_`, which runs `sh -e .vite-hooks/<hook> "$@"` with `node_modules/.bin` on `PATH`.

## 前提

- <skill:@r_masseater/vite-plus-adopt#configure-checks>

## Setup

1. Run `vp config` before `vpa --prepare`, in the `prepare` script. `vpa --prepare` writes hooks only when `.vite-hooks/` exists, and `vp config` is what creates it. In the other order, the first install writes no hook and prints nothing about it.

   ```json
   {
     "scripts": {
       "prepare": "vp config && vpa --prepare"
     }
   }
   ```

2. Declare the hooks. The vpa flags read the same sections of `vite.config.ts` as a plain `vpa` run: `--staged` the `h56m` section, `--commit-msg` the `commitlint` section.

   ```ts
   import { betterleaks } from "@r_masseater/h56m/presets";
   import type {} from "@r_masseater/vite-plus-adopt";
   import { defineConfig } from "vite-plus";

   export default defineConfig({
     commitlint: { extends: ["@commitlint/config-conventional"] },
     h56m: { extend: { path: betterleaks } },
     gitHooks: {
       "pre-commit": ["vp staged", "vpa --staged"],
       "commit-msg": ['vpa --commit-msg "\$1"'],
       "pre-push": ["vpa --pre-push", "vp run verify"],
     },
   });
   ```

3. Run `vp install` (or `vpa --prepare` alone after `vp config` has run once). It prints `Linked <n> git hooks into .vite-hooks` when it wrote or changed a hook, and nothing when every hook was current.

## Core Patterns

### Commands of one hook

Commands run in order under `sh -e`, so the first failing command stops the hook and Git aborts. `"$1"` is the first argument Git passes, such as the message file of `commit-msg`. Write each command as you would in a shell script; there is no extra quoting.

### What `vpa --pre-push` does

Keep it first in `pre-push`, because it reads the refs that Git passes on standard input.

1. It refuses the push when a pushed branch points at a commit other than the checked-out `HEAD`, because the following commands check only the checked-out tree. Push each branch from its own checkout.
2. It fetches the default branch of `origin` and the pushed branch, and when either has commits that `HEAD` lacks, it merges them and stops the push with `Merged ... Push again so the merged tree is checked and pushed.` Run `git push` again; the second run finds nothing to merge and the later commands check the merged tree.
3. On a conflict it aborts the merge and stops with `... has commits that conflict with this branch`. Merge by hand, resolve, and push again.

Deleting a branch or pushing only tags skips the merge.

### Git LFS

When `.gitattributes` uses `filter=lfs`, vpa adds `git lfs <hook> "$@"` at the top of `post-checkout`, `post-commit`, `post-merge` and `pre-push`, so taking over `core.hooksPath` from Git LFS does not lose its hooks. Do not add these lines yourself.

## Common Mistakes

- **Running `vpa --prepare` before `vp config`.** Without `.vite-hooks/` vpa skips the hooks silently, so the repository looks configured and no hook runs.
- **Editing `.vite-hooks/<hook>` by hand.** The next `vpa --prepare` rewrites every file listed in `gitHooks` and deletes the ones it wrote earlier that the section dropped. Change `gitHooks` instead.
- **Committing the hook files.** vpa lists them in `.git/info/exclude`; they are generated per clone. Commit only `vite.config.ts`.
- **A hook name Git does not know.** The section accepts only the Git hook names (`pre-commit`, `commit-msg`, `pre-push`, `prepare-commit-msg`, `post-checkout`, `post-merge`, `post-commit`, `post-rewrite`, `pre-rebase`, `pre-merge-commit`, `pre-auto-gc`, `applypatch-msg`, `pre-applypatch`, `post-applypatch`); any other key fails `vpa --prepare` with `vite.config "gitHooks": ...`.

## Completion

- `.vite-hooks/<hook>` exists for each key of `gitHooks` and holds its commands one per line.
- `git status` does not list `.vite-hooks/`.
- `git commit --allow-empty -m "bad message"` is rejected by the `commit-msg` hook when commitlint requires a type, which proves the hooks run.

## 出典

- [README](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/README.md)
- [git-hooks.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/write-git-hooks/git-hooks.ts)
- [hooks.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/hooks.ts)
- [pushed-refs.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/check-pushed-refs/pushed-refs.ts)
- [merge-remote.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/merge-remote/merge-remote.ts)
- [git-hooks.boundary.test.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/write-git-hooks/git-hooks.boundary.test.ts)
