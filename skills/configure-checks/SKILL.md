---
name: configure-checks
description: >
  Use when configuring or running the vpa CLI of @r_masseater/vite-plus-adopt in a Vite+ repository:
  the h56m, commitlint, textlint, fallow, dependencyRules and gitHooks sections of
  vite.config.ts and the @arethetypeswrong/core replacement for pack.attw. Also use when a vpa check fails.
---

# configure-checks

`vpa` runs the checks that the sections of `vite.config.ts` configure.
They cover secrets with h56m.
They also run commitlint and textlint.
fallow and the dependency rules check the code.
Structure and Feature-Sliced Design rules belong to wism, not vpa.
Run without arguments, it runs every configured check in parallel and prints the results together.

## Setup

1. Install it.

   ```sh
   vp add -D @r_masseater/vite-plus-adopt @r_masseater/h56m/presets
   ```

2. Write the sections. `import type {} from "@r_masseater/vite-plus-adopt"` types them in `defineConfig`.

   ```ts
   import { betterleaks } from "@r_masseater/h56m/presets";
   import type {} from "@r_masseater/vite-plus-adopt";
   import { defineConfig } from "vite-plus";

   export default defineConfig({
     commitlint: { extends: ["@commitlint/config-conventional"] },
     dependencyRules: {
       banned: { "Tests import from vite-plus/test": ["vitest", "@vitest/*"] },
     },
     h56m: { extend: { path: betterleaks } },
     textlint: { ignores: ["CHANGELOG.md"], rules: { "preset-ja-technical-writing": true } },
     fallow: { production: true, rules: { "unused-files": "error" } },
     run: { tasks: { vpa: { command: "vpa", cache: false } } },
   });
   ```

3. List the commands of each git hook in `gitHooks`.

   ```ts
   import type {} from "@r_masseater/vite-plus-adopt";
   import { defineConfig } from "vite-plus";

   export default defineConfig({
     gitHooks: {
       "pre-commit": ["vpa --staged"],
       "commit-msg": ['vpa --commit-msg "$1"'],
       "pre-push": ["vpa --pre-push", "vp run verify"],
       "post-checkout": ['[ "$3" = 0 ] || vp install'],
       "post-merge": ["vp install"],
       "post-rewrite": ["vp install"],
     },
   });
   ```

   `vpa --prepare` writes each hook to `.vite-hooks/<hook>`, where the dispatcher that `vp config` installs runs it. When `.gitattributes` uses LFS, each hook git-lfs needs starts with `git lfs <hook>`. The files are generated, so `vpa --prepare` lists them in `.git/info/exclude` and removes the ones dropped from `gitHooks`. Do not commit them.

   `vpa --pre-push` reads the refs git is about to push and fails when one points at a commit other than `HEAD`. The checks that follow it see only the checked-out tree, so a branch pushed from another checkout, such as the lower branches of a stack pushed in one `git push`, would reach the remote without its own tree being checked.

   It then fetches the default branch and the pushed branch from `origin`. When `HEAD` lacks commits of either, it merges them and fails, so the next push checks and sends the merged tree. A conflict aborts the merge and fails.

In a repository that uses @r_masseater/msch, `repositoryConfig` writes these sections and `msch` runs them. Change them through msch's options instead.

## Section notes

| Section      | Note                                                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `textlint`   | Checks the Markdown that git tracks. List other globs (`files`) and their settings in `textlint.sources`                                        |
| `h56m`       | `filter` is an expression that accepts a finding. `ignoredSecrets` takes SHA-256 hashes of safe secrets. `h56m:allow` on a line skips it        |
| `commitlint` | Compares against `VPA_BASE`, else `origin/HEAD`, `origin/main` or `origin/master`, else the whole history. Run with `cache: false`              |
| `commitlint` | Adds the rule `subject-script`: `[2, "always", ["Han"]]` needs a character of one of the Unicode scripts in the subject, `"never"` forbids them |

## Bundled replacement

`@r_masseater/vite-plus-adopt/attw` has the API of @arethetypeswrong/core on tsrs, the Rust port of TypeScript 7.1, alone.
Pass it as `pack.attw.module`.

```ts
import * as attw from "@r_masseater/vite-plus-adopt/attw";
import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: { attw: { module: attw, profile: "esm-only", level: "error" } },
});
```

This skill describes [`src/app`](../../src/app), [`src/features`](../../src/features), [`src/shared/config/types.ts`](../../src/shared/config/types.ts) and [`README.md`](../../README.md).
