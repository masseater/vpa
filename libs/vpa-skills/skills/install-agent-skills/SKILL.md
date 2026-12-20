---
name: install-agent-skills
description: Use when a Vite+ repository must give coding agents skills from GitHub repositories at pinned commits or from a folder of its own, installed into .agents/skills on every install, with @r_masseater/vite-plus-adopt and the skills section of vite.config.ts. Also use when vpa --prepare reports that a source has no skill of that name, that more than one source provides a skill, that pnpm already links a skill, or that a key takes no commit or needs one. Not for writing the skills themselves.
---

# install-agent-skills

`skills` in `vite.config.ts` maps a source to the skills to take from it. `vpa --prepare` downloads each GitHub source once per commit into a read-only cache (`~/.cache/vpa/skills/`, under `XDG_CACHE_HOME` when set), then replaces `.agents/skills/` with symbolic links (junctions on Windows) to the chosen skills. Every worktree on the machine shares the cache.

## Setup

1. Put `vpa --prepare` in `prepare`, so every `vp install` refreshes the links. When the repository also uses Vite+ Git hooks, keep `vp config` before it.

   ```json
   {
     "scripts": {
       "prepare": "vpa --prepare"
     }
   }
   ```

2. Declare the sources.

   ```ts
   import type {} from "@r_masseater/vite-plus-adopt";
   import { defineConfig } from "vite-plus";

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

3. Run `vpa --prepare`. It prints `Linked <n> skills into .agents/skills`, and `.agents/skills/<name>` is a link to a folder holding `SKILL.md`.

## Core Patterns

### A GitHub source

- The key is `owner/repo`. `commit` is required and must be the full 40-character SHA; a branch, tag or short SHA fails the schema. Pin the commit you read, so every clone gets the same skill text.
- `root` limits the search to one folder or a list of folders. Without it vpa looks through the whole repository.
- `skills` is `"all"` or a list of names. A GitHub skill is named by `name` in the frontmatter of its `SKILL.md`, not by its folder. A `SKILL.md` inside the folder of another skill belongs to that skill and is not offered separately.
- A private repository needs `GITHUB_TOKEN` in the environment. Where GitHub archives cannot be downloaded, such as behind a proxy that blocks codeload.github.com, vpa fetches the commit with `git` instead.

### A folder of this repository

A key that starts with `./` is a folder in this repository. It takes no `commit` and no `root`. Here a skill is named by its folder: every direct subfolder holding `SKILL.md` is offered under the subfolder's name, and `.agents/skills/<name>` links to that folder, so edits show up without another prepare.

### Skills that dependencies ship

pnpm links the skills of approved dependencies into `.agents/skills/` and lists them in the `# pnpm` block of `.agents/skills/.gitignore`. vpa keeps those links, and fails with `pnpm already links <name> into .agents/skills. Take it from one place.` when `skills` names one of them. List in `skills` only what no dependency ships.

### Keeping commits current

Extend the Renovate preset of this package so Renovate proposes new commits:

```json
{ "extends": ["github>masseater/ecosystems//libs/vite-plus-adopt/renovate"] }
```

## Common Mistakes

- **A commit on a `./` key, or none on a GitHub key.** `vpa --prepare` fails with `<key> is a folder in this repository and takes no commit` or `<key> needs a commit`.
- **Naming a GitHub skill by its folder.** When the folder and the frontmatter `name` differ, the run fails with `<repo>@<short sha> has no skill named <folder>. It has: ...`. Copy a name from that list.
- **Two sources with the same skill name.** The run fails with `More than one source provides <name> (...)`, because `.agents/skills/` has one entry per name. Drop the skill from one source's list.
- **Putting files into `.agents/skills/` by hand.** vpa rebuilds the folder from `skills` and the pnpm links; anything else there is removed on the next prepare.

## Completion

- `ls -l .agents/skills` shows one link per declared skill plus the pnpm links, and each target holds `SKILL.md`.
- A second `vpa --prepare` prints the same count and leaves the links unchanged.

## 出典

- [README](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/README.md)
- [config/skills.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/config/skills.ts)
- [install-skills.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-skills/install-skills.ts)
- [archive.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-skills/archive.ts)
- [local.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-skills/local.ts)
- [link.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-skills/link.ts)
- [install-skills.boundary.test.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-skills/install-skills.boundary.test.ts)
