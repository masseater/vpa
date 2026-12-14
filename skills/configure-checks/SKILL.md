---
name: configure-checks
description: Use when a Vite+ repository must lint commit messages, lint Markdown or other prose, find dead code and duplication, scan its Git history for secrets, or enforce rules on the dependencies its workspaces declare, all in one run of the vpa command of @r_masseater/vite-plus-adopt configured from vite.config.ts. Also use when vpa reports a config file outside vite.config.ts, a banned, exact-dependencies, same-specifier or peer-ranges finding, or when moving .textlintrc, commitlint.config or .fallowrc files into vite.config.ts. Git hooks, agent skills and pinned binaries have their own skills.
---

# configure-checks

`vpa` reads the sections `commitlint`, `textlint`, `fallow`, `h56m` and `dependencyRules` of the root `vite.config.ts`, runs every configured one in parallel, prints each check with `✓` or `✗` and its findings grouped by rule, and exits non-zero when any check fails. A check whose section is absent is skipped and not printed.

## Setup

1. Install the package, plus the tools whose checks you turn on. vpa bundles commitlint, textlint and h56m, but runs `fallow` as a command, so install `fallow` too when you add a `fallow` section.

   ```sh
   vp add -D @r_masseater/vite-plus-adopt @r_masseater/h56m
   ```

2. Add the sections to the root `vite.config.ts`. `import type {} from "@r_masseater/vite-plus-adopt"` is what types the keys on `defineConfig`; without it, TypeScript rejects them as unknown properties.

   ```ts
   import { betterleaks } from "@r_masseater/h56m/presets";
   import type {} from "@r_masseater/vite-plus-adopt";
   import { defineConfig } from "vite-plus";

   export default defineConfig({
     commitlint: { extends: ["@commitlint/config-conventional"] },
     textlint: {
       ignores: ["CHANGELOG.md"],
       rules: { "preset-ja-technical-writing": true },
     },
     fallow: { production: true, rules: { "unused-files": "error" } },
     h56m: { extend: { path: betterleaks } },
     dependencyRules: {
       banned: { "Import tests from vite-plus/test": ["vitest", "@vitest/*"] },
     },
     run: { tasks: { vpa: { command: "vpa", cache: false } } },
   });
   ```

3. Delete every config file these tools would otherwise read: `.textlintrc*`, `.textlintignore`, `.commitlintrc*`, `commitlint.config.*`, `.fallowrc.json*`, `fallow.toml`, `.fallow.toml`, and the `commitlint` or `textlint` field of any `package.json`. vpa fails with `config-outside-vite-config` for each one Git lists, even when its section in `vite.config.ts` is complete.

4. Run `vp run vpa`. The result is a list of `✓ <check>` lines and a zero exit code. `cache: false` keeps Vite+ from replaying an earlier result, because the checks read Git history and files outside the task's inputs.

## Core Patterns

### Choose the commits commitlint and h56m read

Both check the commits after the default branch: `VPA_BASE` when set and a commit, otherwise the first of `origin/HEAD`, `origin/main` and `origin/master` that exists. Without any of them they read the whole history, so an old commit that breaks a new rule fails the run. In a shallow or partial clone h56m scans only the files at `HEAD`.

```sh
VPA_BASE=origin/release vp run vpa
```

### Require the script of the commit subject

vpa adds the commitlint rule `subject-script` without a plugin install. `always` requires at least one character of the listed Unicode scripts, `never` forbids them.

```ts
import type {} from "@r_masseater/vite-plus-adopt";
import { defineConfig } from "vite-plus";

export default defineConfig({
  commitlint: {
    extends: ["@commitlint/config-conventional"],
    rules: { "subject-script": [2, "always", ["Han", "Hiragana", "Katakana"]] },
  },
});
```

### Lint prose other than Markdown, or pass rules as modules

textlint checks only `*.md` files that Git lists, tracked or untracked and not ignored, minus `ignores`. Before adding `sources`, `presets`, `filterModules`, `pluginModules` or `reportUnusedDirectives`, read [textlint settings](references/textlint.md): a module given there runs only when it is also turned on by name, and `sources` entries do not inherit `rules`.

### Restrict the dependencies of workspaces

Before writing `banned`, `allowed` or `exactDependencies`, or when vpa reports `same-specifier` or `peer-ranges`, read [dependency rules](references/dependency-rules.md). The `dependencies` check runs whenever `dependencyRules` exists, even as `{}`, and then also fails on any package that two workspaces declare with different specifiers.

### Check the types of a package you publish

When a workspace builds with `vp pack` and its types must be checked by arethetypeswrong, read [attw on tsrs](references/attw.md).

## Common Mistakes

- **Keeping the old config file for the editor.** `.textlintrc.json` next to a `textlint` section fails as `config-outside-vite-config`: an editor or a hand-run textlint would apply rules that vpa never runs, and commitlint would merge its own file under the section. Move what is still needed into `vite.config.ts` and delete the file.
- **Adding `fallow` without the `fallow` command.** vpa runs `fallow` four times (`--skip dupes`, `dead-code --no-production`, `dupes`, `security`), all with `--fail-on-issues`, against a temporary `.fallowrc.json` written from the section. Without the binary on `PATH` the whole run stops with an error instead of a report. Run vpa through `vp run` so `node_modules/.bin` is on `PATH`.
- **Expecting a check from an empty section to be skipped.** Any present section turns its check on. `textlint: {}` lints every Markdown file with no rules and passes, while `dependencyRules: {}` still compares specifiers across workspaces.
- **Running vpa from a workspace directory.** vpa reads `vite.config.ts` in the current directory and fails with `No vite.config file` when there is none. Run it at the repository root.

## Completion

- `vp run vpa` prints only `✓` lines and exits with code 0.
- No file matching the patterns of Setup step 3 is left, which the absence of `config-outside-vite-config` confirms.
- For each rule you added, introduce a violation on purpose (a commit subject, a banned dependency) and see vpa print `✗` with that rule, then revert it. A rule that never fails may be configured under the wrong key.

## 出典

- [README](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/README.md)
- [config/types.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/config/types.ts)
- [checks.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/checks.ts)
- [run-checks.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/run-checks.ts)
- [leftover-configs.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/find-leftover-configs/leftover-configs.ts)
- [fallow-check.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/run-fallow/fallow-check.ts)
- [secret-checks.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/scan-secrets/secret-checks.ts)
- [subject-script.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/check-text/subject-script.ts)
- [run-checks.boundary.test.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/run-checks.boundary.test.ts)
