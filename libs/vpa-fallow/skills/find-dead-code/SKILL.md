---
name: find-dead-code
description: Use when a Vite+ repository must find unused files, exports and dependencies, duplicated code and security candidates with fallow configured in the fallow key of vite.config.ts, through @r_masseater/vpa-fallow, or when moving a .fallowrc.json or fallow.toml into vite.config.ts, or when another command of fallow, such as dead-code --trace, must run with those settings, or when vpa-fallow reports that fallow is not installed, that it skipped a file, that a setting has no effect, or that a run failed at a gate.
---

# find-dead-code

`vpa-fallow` writes the `fallow` key to a temporary `.fallowrc.json` and runs fallow five times side by side with `--fail-on-findings`: `--skip-analyses health`, `dead-code --no-production`, `architecture --no-production`, `health --complexity --coverage-gaps --css` and `security`. It reports each result that fails a run as a finding, once.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Install the tool and fallow, which it runs as a command. The tool needs fallow 4.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-fallow fallow
   ```

2. Add the settings and the task. The key takes the fields of a `.fallowrc.json`.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import { fallow } from "@r_masseater/vpa-fallow";

   export default defineConfig({
     fallow: { production: true, rules: { "unused-file": "error" } },
     run: {
       tasks: {
         fallow: fallow().task,
         verify: { command: [], dependsOn: ["fallow"] },
       },
     },
   });
   ```

3. Delete `.fallowrc.json`, `.fallowrc.jsonc`, `fallow.toml` and `.fallow.toml`.

## Core Patterns

### What is reported

- Each result of level `error`, and each result that a failed gate of fallow counts: clones fail `duplication-findings`, security candidates fail `security-advisory` and code without tests fails `health-coverage-gaps` although fallow calls them warnings. Advice that fails nothing, such as `fallow/refactoring-target`, is left out.
- Each CSS class that no source writes (`fallow/css-dead-surface`), when its rule is `error`. fallow does not read the `class` attribute of `effect/ui/html`, so the tool drops the result for a class that stands as a word in a string literal of a script that imports `effect/ui/html` or calls a method named `class`, such as `html.p.class("lead")` with an `html` from a module of the repository, or that has an object with a `className` key, such as the options of a function that draws elements. Other scripts do not count, since a word such as `preview` stands in many of them for something else. Tests do not count.
- Each CSS rule with an id selector, `!important` or a nesting depth of 3 or more (`fallow/css-selector-complexity`), when its rule is `error`. The tool drops the `complex-selector` results of that rule. fallow adds up every alternative of `:is()`, `:where()`, `:has()` and `:not()` and has no setting for the limit, so `a > b > c` and `a:has(> b)` already go over it.
- Each `fallow-ignore` comment (`suppression-comment`), with or without a reason, in tests as well. It still hides its result from fallow, so remove the comment to see what to fix.
- What fallow did not look at. A finding names the file that it could not parse (`source-parse-degraded`), skipped for its size (`skipped-large-file`, `skipped-minified-file`) or excludes by default (`excluded-by-default-ignore`, for a tracked file under `build/`). A partial type-aware analysis fails when `typeAware.require` is `complete`. Any other notice of fallow is a finding under its own name.
- Each setting that fallow calls without effect, at `vite.config.ts`: an `entry` that fallow finds by itself, an ignored dependency, export, finding, file or cycle that is not there, an override for files that do not exist, and limits in `health.thresholdOverrides` that no function needs. A setting that one of the five runs needs has an effect.
- Each warning of fallow about its config, under the rule `warning`, such as a plugin outside the repository that it skips.
- A failed run that names no result, under the name of the gate that failed it.

The check itself fails, with the message of fallow, when fallow refuses the config, prints no readable report or ends with another code than 0 and 1. It fails with 0 files when no run found a source file to analyze.

### Another command of fallow

`vp run fallow` hands a command of fallow and its arguments to fallow itself, with the settings of the `fallow` key, and prints what fallow prints:

```sh
vp run fallow dead-code --trace src/user.ts:findUser
vp run fallow explain fallow/unused-export
```

Use it instead of `node_modules/.bin/fallow`, which finds no `.fallowrc.json` and answers for the defaults of fallow. `vpa-fallow -- dead-code --trace src/user.ts:findUser` does the same without the task.

### Some files only

`vp run fallow 'src/*.ts'` still analyzes the whole repository, because a file is unused only in view of all others. It reports the results in the files that the given paths lead to, each cycle that one of these files is part of, everything that fallow did not look at and every setting without effect. Results about dependencies stand in `package.json` and `pnpm-workspace.yaml`, so give these as well.

A path that leads to no file that fallow analyzes fails the run and is named. It is mistyped, `ignorePatterns` leaves its files out, fallow excludes them by default, or they are no sources.

## Common Mistakes

- **Naming a directory that is also a command of fallow.** `vp run fallow security` runs `fallow security`. Write `./security` for the files in that directory.
- **Looking for a setting without effect in `vite.config.ts` alone.** The finding names the entry, not a line. A package that writes the `fallow` key for the repository, such as `@r_masseater/msch`, adds entries of its own, and those have to go there.
- **Naming the output of a build in the `fallow` key.** fallow skips what Git ignores, so an entry for these files has no effect and is reported. `.gitignore` is enough.
- **Trusting a setting because no finding names it.** fallow judges the entries of `ignorePatterns`, `ignoreDependencies`, `ignoreExports`, `ignoreFindings`, `ignoreDecorators`, `circularDependencies.allow`, `duplication.ignore`, `health.ignore`, `health.thresholdOverrides` and `overrides`, the globs in `usedClassMembers`, the keys of `workspaces.settings`, and an `entry` that it finds by itself. It says nothing about any other entry without effect, such as an `entry`, `dynamicallyLoaded` or `plugins` entry that matches no file, or a name in `ignoreBinaries` that nothing calls.
- **Relying on a fallow installed elsewhere.** The tool starts `node_modules/fallow` beside `vite.config.ts` and no other one, so that every machine runs the same version. Without it the run reports `not-installed`.
- **Setting `FALLOW_PRODUCTION` or another variable of fallow that stands for a field of its config.** The settings come from the `fallow` key alone, so the tool takes these variables, and `FALLOW_DIFF_FILE`, out of the environment of fallow.
- **Upgrading fallow without fallow-type-aware.** fallow reads only the same version of its companion. The Renovate preset `github>masseater/vpa//libs/vpa-fallow/renovate` raises the two together.
- **Upgrading to fallow 4 with the old names in the `fallow` key.** Version 4 refuses the config fields and rules that it renamed, and the run fails with `unknown rule` or `has been removed`. Put the content of the key in a `.fallowrc.json`, and take over what `fallow migrate v4 --preserve-v3-defaults` prints for it.
- **Setting a rule that another command of fallow checks.** The tool runs neither `fallow flags` nor `fallow audit`, so `feature-flag` and the rules about a change (`added-dependency`, `added-suppression`, `diverged-clone-sibling`, `introduced-clone-group`, `test-only-branch`, `weakened-test`) report nothing.

## Completion

- `vp run fallow` passes.
- A new file that nothing imports is reported as `fallow/unused-file`.

## 出典

- [fallow-check.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-fallow/src/fallow-check.ts)
- [renovate.json](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-fallow/renovate.json)
