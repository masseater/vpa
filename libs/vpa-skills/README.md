# @r_masseater/vpa-skills

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Links agent skills from GitHub repositories at pinned commits, or from folders of the repository, into `.agents/skills` on `vpa install`.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **Source**: a GitHub repository pinned to a commit, or a folder of your own repository.
- **Link**: `vpa install` links the chosen skills of each source into `.agents/skills`.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-skills
```

```json
{
  "scripts": {
    "prepare": "vpa install"
  }
}
```

```ts
// vite.config.ts
import { defineConfig } from "@r_masseater/vpa";
import "@r_masseater/vpa-skills";

export default defineConfig({
  skills: {
    "cloudflare/skills": {
      commit: "0123456789abcdef0123456789abcdef01234567",
      root: "skills",
      skills: ["cloudflare"],
    },
    "./docs/skills": { skills: "all" },
  },
});
```

```sh
vp install
```

## Skills

The package ships an agent skill in `skills/`. Add `permissions: { "@r_masseater/vpa-skills": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

- [install-agent-skills](skills/install-agent-skills/SKILL.md)
