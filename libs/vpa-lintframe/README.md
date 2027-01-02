# @r_masseater/vpa-lintframe

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

The frame of a linter that is a vpa tool: it reads the settings under the linter's key, picks the files, remembers findings per file, and loads rules and parsers written in Rust, so that a linter writes only how it reads a file and the shape of its rules. Its own linter, treelint, runs the rules of the `treelint` key on the syntax trees of JSON, YAML and Markdown files.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **Linter key**: the `extends`, `plugins`, `rules`, `overrides` and `ignores` that every linter built on the frame accepts.
- **Reader and rule shape**: the two parts a linter supplies, how it reads a file and what a rule receives.
- **Cache**: findings are remembered per file, so a file that did not change is not linted again.
- **Native rule**: a rule written in Rust and loaded beside the TypeScript ones.
- **Language**: a parser that gives a linter the syntax trees of its files. A linter that takes one writes no walk, places or fixes of its own. The package brings JSON and YAML, which share one tree of mappings, pairs, sequences and scalars, and Markdown, with headings, lists, links and the like.
- **Dependency rules**: the plugin of treelint for the dependencies in the `package.json` files of a pnpm workspace.
- **Crate**: the Rust crate `vpa-lintframe` in this directory, which a linter with rules or a parser in Rust takes as a Git dependency. Its features `json`, `yaml` and `markdown` add the readers.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add @r_masseater/vpa-lintframe
```

[write-linter](skills/write-linter/SKILL.md) builds a linter of your own. To check JSON, YAML and Markdown files, use treelint:

```ts
import { defineConfig } from "@r_masseater/vpa";
import { dependencies, treelint } from "@r_masseater/vpa-lintframe/data-files";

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

`vp run treelint` prints each finding with its rule, its place and the line it is on. `vp exec vpa-lintframe --fix` applies the fixes.

## Skills

Add `permissions: { "@r_masseater/vpa-lintframe": { skills: true } }` to `pnpm-workspace.yaml`, and `vp install` links the agent skills of the package into the skill directories of your agents.

- [write-linter](skills/write-linter/SKILL.md)
- [read-language](skills/read-language/SKILL.md)
- [check-data-files](skills/check-data-files/SKILL.md)
