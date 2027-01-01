# @r_masseater/vpa-treelint

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

A linter for JSON, YAML and Markdown files on the frame of [vpa-lintframe](https://www.npmjs.com/package/@r_masseater/vpa-lintframe). It reads each file into a syntax tree in Rust and runs the rules of the `treelint` key of `vite.config.ts` on that tree, so that a check of such a file is a rule of a few lines and not a linter of its own.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **Tree**: what a file is read into. JSON and YAML share one tree of mappings, pairs, sequences and scalars, and Markdown has one of headings, lists, links and the like. Every node knows its place in the file.
- **Rule**: functions that treelint calls with the nodes of a type, and that report findings with a place and, when there is one, a fix.
- **Dependency rules**: the plugin of the package for the dependencies in the `package.json` files of a pnpm workspace.
- **Reader crate**: the Rust crate `vpa-treelint` in this directory with the three languages, which a linter with its own rules in Rust takes as a Git dependency.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-treelint
```

```ts
import { defineConfig } from "@r_masseater/vpa";
import { treelint } from "@r_masseater/vpa-treelint";
import { dependencies } from "@r_masseater/vpa-treelint/dependencies";

export default defineConfig({
  treelint: {
    plugins: { dependencies: dependencies() },
    rules: {
      "dependencies/banned": [
        "error",
        { bans: { "Oxlint replaces it": { packages: ["eslint", "@eslint/*"] } } },
      ],
      "dependencies/versions": "error",
      "dependencies/peer-ranges": "error",
    },
  },
  run: { tasks: { treelint: treelint().task } },
});
```

`vp run treelint` prints each finding with its rule, its place and the line it is on. `treelint --fix` applies the fixes.

## Skills

Add `permissions: { "@r_masseater/vpa-treelint": { skills: true } }` to `pnpm-workspace.yaml`, and `vp install` links the agent skills of the package into the skill directories of your agents.

- [check-data-files](skills/check-data-files/SKILL.md)
