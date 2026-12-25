# @r_masseater/vpa-commitlint

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Lints commit messages with [commitlint](https://commitlint.js.org), configured in the `commitlint` key of `vite.config.ts` instead of `commitlint.config.js`, as a vpa tool. It checks the messages of the current branch in a task and the message being written in a `commit-msg` hook.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **`commitlint` key**: the commitlint config, written in `vite.config.ts`.
- **Two checkpoints**: a task checks the commits of the current branch, and a `commit-msg` hook checks the message being written.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-commitlint @commitlint/config-conventional
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import { commitlint } from "@r_masseater/vpa-commitlint";

export default defineConfig({
  commitlint: { extends: ["@commitlint/config-conventional"] },
  run: {
    tasks: {
      commitlint: commitlint().task,
      verify: { command: [], dependsOn: ["commitlint"] },
    },
  },
});
```

```sh
vp install
vp run commitlint
```

## Skills

The package ships an agent skill in `skills/`. Add `permissions: { "@r_masseater/vpa-commitlint": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

- [lint-commit-messages](skills/lint-commit-messages/SKILL.md)
