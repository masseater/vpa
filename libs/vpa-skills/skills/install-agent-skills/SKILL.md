---
name: install-agent-skills
description: Use when a Vite+ repository must give coding agents skills from GitHub repositories at pinned commits, installed into .agents/skills on every install, with @r_masseater/vpa-skills and the skills key of vite.config.ts. Also use when vpa install reports that a source has no skill of that name or declares it in more than one folder, that more than one source provides a skill, that pnpm already links a skill, that something in .agents/skills is no link, or that the skills key does not fit. Not for writing the skills themselves.
---

# install-agent-skills

`skills` in `vite.config.ts` maps a source to the skills to take from it. `vpa install` downloads each GitHub source once per commit into a read-only cache (`~/.cache/vpa/skills/`, under `XDG_CACHE_HOME` when set), then links the chosen skills into `.agents/skills/` (symbolic links, junctions on Windows). Every repository and worktree on the machine shares the cache.

## Setup

1. Install the tool and put `vpa install` in `prepare`, so every `vp install` refreshes the links. When the repository also uses Vite+ Git hooks, keep `vp config` before it.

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

2. Import the tool and declare the sources.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import "@r_masseater/vpa-skills";

   export default defineConfig({
     skills: {
       "cloudflare/skills": {
         commit: "0123456789abcdef0123456789abcdef01234567",
         root: "skills",
         skills: ["cloudflare"],
       },
     },
   });
   ```

3. Run `vp install`. It prints `Linked <n> skills into .agents/skills`, and `.agents/skills/<name>` is a link to a folder holding `SKILL.md`. When a source fails, the others are still linked, the links of the failed one stay as they are, and the install then fails with every message.

## Core Patterns

### A GitHub source

- The key is `owner/repo`. `commit` is required and must be the full 40-character SHA; a branch, tag or short SHA fails the schema. Pin the commit you read, so every clone gets the same skill text.
- `root` limits the search to one folder. Without it the tool looks through the whole repository. Write the path from the top of the repository, such as `skills` or `plugins/x/skills`, without `./`.
- `skills` lists at least one name. A skill is named by `name` in the frontmatter of its `SKILL.md`, not by its folder. A `SKILL.md` inside the folder of another skill belongs to that skill and is not offered separately.
- When two folders under `root` declare a chosen name, the run fails with `<repo>@<short sha> declares <name> (<folder>, <folder>) in more than one folder; choose one with "root"`.
- A symbolic link inside a skill becomes a copy of the file or folder that it leads to in the repository. A skill folder that is itself a link is not offered; set `root` to where the real folder lies.
- A private repository needs `GITHUB_TOKEN` in the environment. Where GitHub archives cannot be downloaded, such as behind a proxy that blocks codeload.github.com, the tool fetches the commit with `git` instead. It never asks for a login: without access it fails.

### Skills that dependencies ship

pnpm links the skills of approved dependencies into `.agents/skills/` and lists them in the `# pnpm` block of `.agents/skills/.gitignore`. The tool keeps those links, and fails with `pnpm already links <name> into .agents/skills. Take it from one place.` when `skills` names one of them. List in `skills` only what no dependency ships.

A skill of the repository itself comes the same way: put it into the `skills/` folder of a workspace package that another package of the workspace depends on, and approve it with `skills: true` for that package under `permissions` in `pnpm-workspace.yaml`.

### Removing a skill

Delete it from `skills` and run `vpa install`: the tool removes its links that `skills` no longer names. Keep `skills: {}` for that run when it was the last source. It leaves everything else in `.agents/skills/` alone, such as `.gitkeep`, a skill folder written by hand or a link to another place.

### Keeping commits current

Extend the Renovate preset of this package so Renovate proposes new commits:

```json
{ "extends": ["github>masseater/vpa//libs/vpa-skills/renovate"] }
```

## Common Mistakes

- **Naming a skill by its folder.** When the folder and the frontmatter `name` differ, the run fails with `<repo>@<short sha> has no skill named <folder>. It has: ...`. Copy a name from that list.
- **Two sources with the same skill name.** The run fails with `More than one source provides <name> (...)`, because `.agents/skills/` has one entry per name. Drop the skill from one source's list.
- **A folder of your own under a declared name.** The run fails with `<path> is no link, so "skills" cannot replace it; move it away or take its name out of "skills"`, and leaves the folder as it is.
- **Editing or deleting files through a link.** `rm -rf .agents/skills/<name>/` with the slash at the end empties the copy in the cache that every repository shares. The next `vpa install` anywhere downloads a skill again when its `SKILL.md` is missing or empty. It does not notice other changes; delete the folder of the commit from the cache to get them back.

## Completion

- `ls -l .agents/skills` shows one link per declared skill beside the pnpm links, and each target holds `SKILL.md`.
- A second `vpa install` prints the same count and leaves the links unchanged.

## 出典

- [settings.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-skills/src/settings.ts)
- [install-skills.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-skills/src/install-skills/install-skills.ts)
- [archive.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-skills/src/install-skills/archive.ts)
- [link.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-skills/src/install-skills/link.ts)
- [install-skills.boundary.test.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-skills/src/install-skills/install-skills.boundary.test.ts)
