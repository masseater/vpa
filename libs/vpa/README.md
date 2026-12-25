# @r_masseater/vpa

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="vpa logo" width="256">

Puts tools in the `vite.config.ts` of a [Vite+](https://viteplus.dev) repository, each configured by one top-level key that `vite.config.ts` type-checks and run as its own binary from a Vite+ task. `vpa install` runs the installs of the tools that `vite.config.ts` imports, such as Git hooks or pinned command-line binaries.

Every tool prints its findings in the same format, with the rule, file, line, column and the line itself, and fails the task when there is any. Run the tool's binary with `--fix` to correct the findings that carry a fix.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **Tool**: one checker or installer, configured by its own top-level key of `vite.config.ts` and run from a Vite+ task.
- **Finding**: one reported problem, with its rule, file, line, column and the line itself. A tool with any finding fails its task.
- **Install**: the part of a tool that `vpa install` runs, for the tools that `vite.config.ts` imports.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-fallow @r_masseater/vpa-git-hooks
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { fallow } from "@r_masseater/vpa-fallow";
import "@r_masseater/vpa-git-hooks";

export default defineConfig({
  fallow: { production: true },
  gitHooks: { "pre-push": ["vp run verify"] },
  run: {
    tasks: {
      fallow: fallow().task,
      verify: { command: [], dependsOn: ["fallow"] },
    },
  },
});
```

```json
{
  "scripts": {
    "prepare": "vp config && vpa install"
  }
}
```

```sh
vp install
vp run verify
```

## Skills

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/vpa": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

- [add-tools](skills/add-tools/SKILL.md): put existing tools into `vite.config.ts` and fix their findings
- [write-tool](skills/write-tool/SKILL.md): write a new tool on `defineTool` and `commandOf`
