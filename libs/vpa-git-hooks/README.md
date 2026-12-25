# @r_masseater/vpa-git-hooks

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Writes the Git hooks listed in the `gitHooks` key of `vite.config.ts` on `vpa install`.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **`gitHooks` key**: for each Git hook, the commands it runs.
- **Install**: `vpa install` writes those hooks into the repository.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```json
{
  "scripts": {
    "prepare": "vp config && vpa install"
  }
}
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import "@r_masseater/vpa-git-hooks";

export default defineConfig({
  gitHooks: {
    "pre-commit": ["vp staged"],
    "commit-msg": ['vpa-commitlint file "\$1"'],
    "pre-push": ["vp run verify"],
  },
});
```

```sh
vp install
```

## Skills

The package ships an agent skill in `skills/`. Add `permissions: { "@r_masseater/vpa-git-hooks": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

- [wire-git-hooks](skills/wire-git-hooks/SKILL.md)
