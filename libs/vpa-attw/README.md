# @r_masseater/vpa-attw

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Checks the published types of the packages of a repository with [arethetypeswrong](https://arethetypeswrong.github.io) (`@arethetypeswrong/core`) on tsrs, the TypeScript 7 compiler, as a vpa tool and as the `attw` module of `vp pack`. Each problem that it finds is a finding with the rule `attw/<problem kind>`, which names the place, the resolution modes that show it, such as `node16-esm` or `bundler`, and what is wrong.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **Resolution mode**: how a consumer resolves the package, such as `node16-esm` or `bundler`. Types are checked for each mode.
- **Finding**: a problem with every mode that shows it, named `attw/<problem kind>`.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-attw
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { attw } from "@r_masseater/vpa-attw";

export default defineConfig({
  attw: { ignoreResolutions: ["node10", "node16-cjs"] },
  run: {
    tasks: {
      attw: { ...attw().task, dependsOn: [{ task: "build", from: "dependencies" }] },
      verify: { command: [], dependsOn: ["attw"] },
    },
  },
});
```

```sh
vp install
vp run verify
```

## Skills

The package ships an agent skill in `skills/`. Add `permissions: { "@r_masseater/vpa-attw": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

- [check-package-types](skills/check-package-types/SKILL.md)
