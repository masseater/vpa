# @r_masseater/vpa-textlint

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Lints Markdown and other prose with [textlint](https://textlint.org), configured in the `textlint` key of `vite.config.ts` instead of `.textlintrc`, as a vpa tool.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **`textlint` key**: the textlint config, written in `vite.config.ts`.
- **Rule and preset**: the textlint packages you install and turn on by name.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-textlint textlint-rule-preset-ja-technical-writing
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { textlint } from "@r_masseater/vpa-textlint";

export default defineConfig({
  textlint: {
    ignores: ["CHANGELOG.md"],
    rules: { "preset-ja-technical-writing": true },
  },
  run: {
    tasks: {
      textlint: textlint().task,
      verify: { command: [], dependsOn: ["textlint"] },
    },
  },
});
```

```sh
vp install
vp run verify
```

## Skills

The package ships an agent skill in `skills/`. Add `permissions: { "@r_masseater/vpa-textlint": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

- [lint-prose](skills/lint-prose/SKILL.md)
