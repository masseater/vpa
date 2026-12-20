# Tools for vite.config.ts

![Logo](logo.svg)

Puts the checks and installs of a [Vite+](https://viteplus.dev) repository into its `vite.config.ts`. Each tool reads its settings from one top-level key that `vite.config.ts` type-checks, runs as a Vite+ task, and reports findings in one shared format, so `vp run verify` runs every check and `vpa install` sets up every hook, binary and skill.

## Why

A repository that lints commits, prose and dead code usually keeps a config file per tool (`commitlint.config.js`, `.textlintrc`, `.fallowrc.json`), a hook manager, and scripts that each print and fail in their own way. Here all of it is one typed object in `vite.config.ts`, a tool refuses to run while its own config file still exists, and every tool fails for the same reasons: a finding, settings of the wrong shape, no files to check, or no enabled rules.

## Packages

- [`@r_masseater/vpa`](https://www.npmjs.com/package/@r_masseater/vpa): the base. `defineConfig`, `defineTool`, the format of findings, and the `vpa install` command
- [`@r_masseater/vpa-commitlint`](https://www.npmjs.com/package/@r_masseater/vpa-commitlint): commit messages with [commitlint](https://commitlint.js.org)
- [`@r_masseater/vpa-textlint`](https://www.npmjs.com/package/@r_masseater/vpa-textlint): Markdown and prose with [textlint](https://textlint.org)
- [`@r_masseater/vpa-fallow`](https://www.npmjs.com/package/@r_masseater/vpa-fallow): unused code and duplication with [fallow](https://docs.fallow.tools)
- [`@r_masseater/vpa-attw`](https://www.npmjs.com/package/@r_masseater/vpa-attw): published package types with [arethetypeswrong](https://arethetypeswrong.github.io)
- [`@r_masseater/vpa-git-hooks`](https://www.npmjs.com/package/@r_masseater/vpa-git-hooks): Git hooks written on `vpa install`
- [`@r_masseater/vpa-dependencies`](https://www.npmjs.com/package/@r_masseater/vpa-dependencies): command-line binaries pinned by version and checksum, and apt packages
- [`@r_masseater/vpa-skills`](https://www.npmjs.com/package/@r_masseater/vpa-skills): agent skills from pinned GitHub commits or local folders
- [`@r_masseater/vpa-lintframe`](https://www.npmjs.com/package/@r_masseater/vpa-lintframe): the frame for writing a linter as a tool, with rules in TypeScript or Rust

## Getting started

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later. Install the base and the tools you want:

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-commitlint @r_masseater/vpa-fallow @r_masseater/vpa-git-hooks @commitlint/config-conventional fallow
```

Configure them in `vite.config.ts`. Each import adds its key to `defineConfig`, and each tool's `task` runs its binary:

```ts
import { defineConfig } from "@r_masseater/vpa";
import { commitlint } from "@r_masseater/vpa-commitlint";
import { fallow } from "@r_masseater/vpa-fallow";
import "@r_masseater/vpa-git-hooks";

export default defineConfig({
  commitlint: { extends: ["@commitlint/config-conventional"] },
  fallow: { production: true },
  gitHooks: {
    "commit-msg": ['vpa-commitlint file "$1"'],
    "pre-push": ["vp run verify"],
  },
  run: {
    tasks: {
      commitlint: { ...commitlint.task, cache: false },
      fallow: fallow.task,
      verify: { command: [], dependsOn: ["commitlint", "fallow"] },
    },
  },
});
```

Run the installs on every `vp install`:

```json
{
  "scripts": {
    "prepare": "vp config && vpa install"
  }
}
```

Then:

```sh
vp install
vp run verify
```

Every tool prints each finding the same way, as its rule, its file, line and column, and the source line with the finding underlined, then a one-line summary, and the task fails when there is any finding.

## Writing a tool

A tool is a package that calls `defineTool` with its key, the schema of its settings and a check, and ships a binary that hands the definition to `runTool`. A linter builds its check with `defineLinter` from `@r_masseater/vpa-lintframe`, which reads `extends`, `plugins`, `rules`, `overrides` and `ignores` for it. The `write-tool` and `write-linter` skills in those packages walk through both.

## Agent skills

Every package ships skills for coding agents in its `skills/` directory, such as `add-tools` for putting tools into `vite.config.ts` and fixing their findings.

## License

MIT. Each package carries its own `LICENSE`.
