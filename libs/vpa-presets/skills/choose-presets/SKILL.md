---
name: choose-presets
description: Use when the presets key of a vite.config.ts is to be written or changed, such as switching a decision on in every tool at once, giving a preset its parameters, allowing a banned package in one workspace, giving a rule other options than a preset does, or adding a decision of one repository as local/<name> with definePreset; or when loading the config fails with プリセットから設定を組み立てられない, or vpa-presets reports a file that may not exist. Covers what a repository can and cannot set against a preset. Not for a tool whose settings no preset touches.
---

# choose-presets

A decision such as "format with `vp fmt` only" needs settings in several tools. Written one by one, one of them is forgotten, or is switched off for a single file and never comes back, and later nobody can tell which settings belong together and why.

With presets, `vite.config.ts` names its decisions. A setting that deviates from one says from which preset and for what reason, and the config does not load as long as two demands contradict each other or a line changes nothing.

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

### Deviate from a preset

Name the preset under `except`, then give the reason, then the value in the shape of the config. A workspace writes the exceptions for its own files.

```ts
export default defineConfig({
  presets: {
    except: {
      "effect-tar": {
        "customers still send archives that effect cannot read": {
          fallow: { bannedDependencies: ["tar"] },
        },
      },
      "vp-lint": {
        "unpdf has no named exports": {
          lint: {
            overrides: [
              {
                files: ["src/**/*.ts"],
                rules: { "import/no-namespace": ["error", { ignore: ["unpdf"] }] },
              },
            ],
          },
        },
      },
    },
  },
});
```

A repository can deviate in three places only: the options of a rule, which is also how it turns on a rule that a preset leaves off, `fallow.bannedDependencies` and `fallow.ignoreDependencies`.

What wins over what, and what each line of a repository comes to, is in [how presets are composed](references/composition.md).

It cannot switch a rule off, take files out of a check, change another value of a preset or keep a banned file, whatever the reason. Change the code. When the decision itself is wrong, change the preset in the package that holds it, for every repository.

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
- **Pasting the text of an error as it is.** The error prints the exception or the preset to write with `<理由>` in place of the reason. The config does not load until a real reason stands there.
- **Naming one of two presets that ask for the same value.** Both still ask for it. The error lists all of them; put the exception under each.
- **Splitting an ordered list between presets.** A list such as `gitHooks["pre-push"]` is the union of what everyone lists, in an order that nobody chose. Commands that depend on their order belong in one string, or in one preset.

## Completion

- `vp run verify` passes.
- A file that a preset bans, such as `.oxlintrc.json` with `vp-lint` on, is reported by `vpa-presets` with the reason of the preset.

## 出典

- [the concepts and the usage](../../README.md)
