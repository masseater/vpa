---
name: choose-presets
description: Use when the presets key of a vite.config.ts is to be written or changed, such as switching a decision on in every tool at once, giving a preset its parameters, or adding a decision of one repository as local/<name> with definePreset; or when loading the config fails with プリセットから設定を組み立てられない, or vpa-presets reports a file that may not exist. Covers what a repository can and cannot set against a preset. Not for a tool whose settings no preset touches.
---

# choose-presets

A decision such as "format with `vp fmt` only" needs settings in several tools. Written one by one, one of them is forgotten, or is switched off for a single file and never comes back, and later nobody can tell which settings belong together and why.

With presets, `vite.config.ts` names its decisions. The config does not load as long as two demands contradict each other, a repository sets something against a preset, or a line changes nothing.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

Write `presets` in the config that you give to the `defineConfig` of the package that hands the presets out, such as msch. Without such a package, compose the config yourself as in [the usage](../../README.md).

Put the task of `bannedFiles` and the one of `vpa-fallow` under `verify`. Without them nothing reports the files and packages that the presets ban.

## Core Patterns

### Switch a decision on

```ts
export default defineConfig({
  presets: {
    "effect-tar": true,
    "vp-fmt": { stagedMemory: "4GiB" },
  },
});
```

The type of `presets` completes the names and the parameters. Switch a preset on in the `vite.config.ts` of the root: nearly all of them ban packages or set a value that counts for the whole repository, and a workspace cannot ask for that. In a workspace a preset can stand that only sets rules, such as `named-exports`, and it covers the files of that workspace.

### When a preset does not fit

A repository cannot set anything against a preset, whatever the reason: not another value or other options for a rule, no file left out of a check, no banned file or package. Change the code. When the decision itself is wrong, or does not hold for some kind of file, change the preset in the package that holds it, for every repository.

What a repository can do is add: turn on a rule that no preset speaks of, give options to a rule that only a category asks for, ban more files and packages, and name under `fallow.ignoreDependencies` the packages that `fallow` cannot see. Each of these goes into a preset of the repository, as below.

What wins over what, and what each line of a repository comes to, is in [how presets are composed](references/composition.md).

### Add a decision of one repository

```ts
import { definePreset } from "@r_masseater/vpa-presets";

export default defineConfig({
  presets: {
    "local/one-logger": definePreset({
      reason: "logs go through our logger, which removes secrets",
      parts: {
        lint: { rules: { "eslint/no-console": ["error", { allow: ["error"] }] } },
        fallow: { bannedDependencies: ["pino", "winston"] },
        bannedFiles: { files: ["**/log4js.json"] },
      },
    }),
  },
});
```

Write the settings of `fmt`, and of every key in which a preset sets rules, in such a preset instead of the key itself, so that each has a reason. Write a rule with the name of its plugin. `vp-lint` loads the plugins of Oxlint; without it, or for another plugin, load it in the same preset with `plugins`, or with `jsPlugins: [{ name: "own", specifier: "./own.js" }]`, where the rule is then `own/<rule>`. A plugin counts for the whole repository, so load it in the root. A `local/` preset takes no parameters. A glob has a slash and uses only names, `*`, `**` and `{a,b}`.

## Common Mistakes

- **Writing down what a preset already sets.** The line changes nothing, so the config does not load. Remove it.
- **Pasting the text of an error as it is.** The error prints the preset to write with `<理由>` in place of the reason. The config does not load until a real reason stands there.
- **Looking for a way around a preset.** There is no `except` in the config of a repository, and a `local/` preset cannot have one either. Change the code, or the preset.
- **Splitting an ordered list between presets.** A list such as `gitHooks["pre-push"]` is the union of what everyone lists, in an order that nobody chose. Commands that depend on their order belong in one string, or in one preset.

## Completion

- `vp run verify` passes.
- A file that a preset bans, such as `.oxlintrc.json` with `vp-lint` on, is reported by `vpa-presets` with the reason of the preset.

## 出典

- [the concepts and the usage](../../README.md)
