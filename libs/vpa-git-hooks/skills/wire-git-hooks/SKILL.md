---
name: wire-git-hooks
description: Use when a Vite+ repository needs Git hooks declared in the gitHooks key of vite.config.ts with @r_masseater/vpa-git-hooks, such as linting the commit message or running the checks before a push, and when a hook listed there never runs, runs stale commands, or a push stops after the pre-push merge of the default branch. The tools the hooks call are set up with add-tools.
---

# wire-git-hooks

`gitHooks` in `vite.config.ts` lists shell commands per Git hook. `vpa install` writes each list to `.vite-hooks/<hook>`, removes the hooks it wrote earlier that the key no longer lists, and keeps them out of Git through `.vite-hooks/.gitignore`. Vite+ runs the files: `vp config` points Git at its dispatcher in `.vite-hooks/_`, which runs `sh -e .vite-hooks/<hook> "$@"` with `node_modules/.bin` on `PATH`.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Run `vp config` before `vpa install`, in the `prepare` script. `vpa install` writes hooks only when `.vite-hooks/` exists, and `vp config` is what creates it. In the other order, the first install writes no hook and prints `No git hooks written: .vite-hooks does not exist. vp config creates it.`

   ```json
   {
     "scripts": {
       "prepare": "vp config && vpa install"
     }
   }
   ```

2. Import the tool and declare the hooks.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import "@r_masseater/vpa-git-hooks";

   export default defineConfig({
     gitHooks: {
       "pre-commit": ["vp staged"],
       "commit-msg": ['vpa-commitlint file "\$1"'],
       "pre-push": ["vp run verify"],
     },
   });
   ```

3. Run `vp install`. It prints `Linked <n> git hooks into .vite-hooks` when it wrote or changed a hook, and nothing when every hook was current. Run it in each linked worktree too: the hooks belong to one worktree, and Git runs none in a worktree that has no `.vite-hooks/`.

## Core Patterns

### Commands of one hook

Commands run in order under `sh -e`, so the first failing command stops the hook and Git aborts. `"$1"` is the first argument Git passes, such as the message file of `commit-msg`. Write each command as you would in a shell script; there is no extra quoting.

### Merging the default branch before a push

`prePush` of this package refuses a push that brings a tree nobody checked: a branch that points at a commit other than the checked-out `HEAD`, and a tag or any other ref, such as `refs/notes/commits`, whose commit is neither `HEAD` nor on `origin` yet. Then it reads the default branch of `origin` and the branch that the push updates, and merges what `HEAD` lacks. It leaves out commits that this clone pushed and has replaced since, such as by an amend. A shallow clone that seems to lack commits gets the rest of its history first, because a merge from a cut history can bring back files that the branch deleted. After a merge it stops the push with `Merged ... Push again so the merged tree is checked and pushed.`; on a conflict it aborts the merge and asks you to merge by hand. When `origin` cannot be read, or a merge of yours is not concluded yet, it stops the push and changes nothing. A command that runs it must come first in `pre-push`, because it reads the refs Git passes on standard input.

### Git LFS

When the `.gitattributes` at the root uses `filter=lfs`, the tool adds `git lfs <hook> "$@"` at the top of `post-checkout`, `post-commit`, `post-merge` and `pre-push`, so taking over `core.hooksPath` from Git LFS does not lose its hooks. In `pre-push`, your commands still get the refs that Git LFS has read. Do not add these lines yourself.

## Common Mistakes

- **Running `vpa install` before `vp config`.** Without `.vite-hooks/` the tool only prints that it wrote no hook, and the install succeeds, so the repository looks configured and no hook runs.
- **Editing `.vite-hooks/<hook>` by hand.** The next `vpa install` rewrites every hook listed in `gitHooks`, and deletes each hook that the key does not list and whose first line says that `vpa install` wrote it. Change `gitHooks` instead. A hook without that line stays as long as `gitHooks` does not list it.
- **Committing the hook files.** `.vite-hooks/.gitignore` hides them and itself; they are generated in each worktree. Commit only `vite.config.ts`.
- **A hook name Git does not know.** The section accepts only the Git hook names (`pre-commit`, `commit-msg`, `pre-push`, `prepare-commit-msg`, `post-checkout`, `post-merge`, `post-commit`, `post-rewrite`, `pre-rebase`, `pre-merge-commit`, `pre-auto-gc`, `applypatch-msg`, `pre-applypatch`, `post-applypatch`); any other key fails `vpa install` with `vite.config.ts の gitHooks の形が合わない`.

## Completion

- `.vite-hooks/<hook>` exists for each key of `gitHooks` and holds its commands one per line, below a line that names `vpa install`.
- `git status` does not list `.vite-hooks/`.
- `git commit --allow-empty -m "bad message"` is rejected by the `commit-msg` hook when commitlint requires a type, which proves the hooks run.

## 出典

- [git-hooks.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-git-hooks/src/write-git-hooks/git-hooks.ts)
- [install.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-git-hooks/src/install.ts)
- [pre-push.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-git-hooks/src/pre-push.ts)
- [merge-remote.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-git-hooks/src/merge-remote/merge-remote.ts)
- [git-hooks.boundary.test.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-git-hooks/src/write-git-hooks/git-hooks.boundary.test.ts)
