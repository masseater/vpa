# @r_masseater/vpa-presets

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Switches one decision on in every tool of `vite.config.ts` at once: a preset gives the decision a name and a reason, and writes the settings, the hooks, the files that must not exist and the packages that must not be used. When two presets, or a preset and your own settings, contradict each other, loading the config fails with both sides, their reasons and what to write instead.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **Preset**: one decision, with a name, a reason and its parts, which are values for the keys of `vite.config.ts`. `true` switches it on; a preset with parameters takes an object that its schema accepts. Any presets of this package can be on together, and each gives beside the others what it gives alone.
- **Ban**: a part that names files (`bannedFiles`) or packages (`fallow.bannedDependencies`) that have no place beside the decision. The tool `bannedFiles` reports the files, `vpa-fallow` the packages.
- **Exception**: a value that one preset wants otherwise than another asks for, written in `definePreset` under `except` with the name of that other preset. Only a preset that is handed out has exceptions; a repository has none.
- **Distributor and repository**: the config that hands the presets out decides, and a repository adds to it. A repository cannot change what a preset asks for, not even with a reason: change the preset or the code. It can turn on rules that no preset speaks of, ban more, and name packages that `fallow` must ignore.
- **Composition**: `composeWith` turns the `presets` of all configs into the settings of the tools. The order in which presets, exceptions and configs are written never matters. It builds only the keys that it is asked for: a part written as a function runs only when its key is wanted, once for each directory in which its preset is on.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-presets @r_masseater/vpa-fallow effect fallow
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { fallow } from "@r_masseater/vpa-fallow";
import { bannedFiles, composeWith } from "@r_masseater/vpa-presets";
import { Effect, Option } from "effect";

const composed = composeWith({})(
  [
    {
      name: "vite.config.ts",
      config: {
        presets: { "effect-tar": true, "nothing-unused": true, "vp-run": true },
        run: {
          tasks: {
            bannedFiles: bannedFiles().task,
            fallow: fallow().task,
            verify: { command: [], dependsOn: ["bannedFiles", "fallow"] },
          },
        },
      },
    },
  ],
  Option.none(),
);

export default defineConfig(await Effect.runPromise(composed));
```

```json
{ "scripts": { "prepare": "vp config" } }
```

`fallow` counts the packages that `vite.config.ts` runs as used only when a script, a hook or a workflow runs `vp`.

```sh
vp run verify
```

## Skills

The package ships an agent skill in `skills/`. Add `permissions: { "@r_masseater/vpa-presets": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

- [choose-presets](skills/choose-presets/SKILL.md)
