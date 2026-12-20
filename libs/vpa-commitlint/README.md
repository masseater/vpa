# @r_masseater/vpa-commitlint

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Lints commit messages with commitlint configured in the `commitlint` key of `vite.config.ts`, as a vpa tool.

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
      commitlint: { ...commitlint.task, cache: false },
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

- [lint-commit-messages](skills/lint-commit-messages/SKILL.md)
