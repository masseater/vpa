# Task: give agents a skill of another repository

The GitHub repository `owner/skills` keeps agent skills under `skills/`. At the commit `0123456789abcdef0123456789abcdef01234567`, its folder `skills/notes` holds a `SKILL.md` whose frontmatter says `name: release-notes`. Make this skill available to coding agents in `.agents/skills/` on each install.

## Check

A solution is the `skills` key of `vite.config.ts`. [The check](../../../src/skill-tasks.boundary.test.ts) runs `vpa install` with the solution's `vite.config.ts`, standing in for GitHub with an archive of that commit, and expects `.agents/skills/` to hold only `release-notes`. It also confirms that the skill named by its folder, a branch in place of the commit, and a folder of the repository itself as the key fail and link nothing.
