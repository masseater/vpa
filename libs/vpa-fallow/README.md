# @r_masseater/vpa-fallow

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Finds unused files, exports and dependencies, duplicated code and security candidates with [fallow](https://docs.fallow.tools), configured in the `fallow` key of `vite.config.ts` instead of `.fallowrc.json`, as a vpa tool.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **`fallow` key**: the fallow config, written in `vite.config.ts`.
- **Finding**: an unused file, export or dependency, a duplicate, a security candidate, or a setting in the key that has no effect.

## Usage

Requires Node.js 26.13.1 or later, Vite+ 1.10 or later and fallow 3.59 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-fallow fallow
```

```ts
// vite.config.ts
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

```sh
vp install
vp run verify
```

## Skills

Add `permissions: { "@r_masseater/vpa-fallow": { skills: true } }` to `pnpm-workspace.yaml`, and `vp install` links the agent skills of the package into the skill directories of your agents.

- [find-dead-code](skills/find-dead-code/SKILL.md)
