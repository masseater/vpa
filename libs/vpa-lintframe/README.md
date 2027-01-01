# @r_masseater/vpa-lintframe

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

The frame of a linter that is a vpa tool. It reads the `extends`, `plugins`, `rules`, `overrides` and `ignores` of the linter's key, picks the files to check, remembers findings per file, and loads rules written in Rust, so that a linter writes only how it reads a file and the shape of its rules.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **Linter key**: the `extends`, `plugins`, `rules`, `overrides` and `ignores` that every linter built on the frame accepts.
- **Reader and rule shape**: the two parts a linter supplies, how it reads a file and what a rule receives.
- **Cache**: findings are remembered per file, so a file that did not change is not linted again.
- **Native rule**: a rule written in Rust and loaded beside the TypeScript ones.
- **Language**: a parser that gives a linter the syntax trees of its files. A linter that takes one writes no walk, places or fixes of its own.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add @r_masseater/vpa-lintframe
```

## Skills

Add `permissions: { "@r_masseater/vpa-lintframe": { skills: true } }` to `pnpm-workspace.yaml`, and `vp install` links the agent skills of the package into the skill directories of your agents.

- [write-linter](skills/write-linter/SKILL.md)
- [read-language](skills/read-language/SKILL.md)
