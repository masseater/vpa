# Task: give agents the repository's own skills

The repository keeps agent skills under `docs/agent-skills/`, one folder per skill with a `SKILL.md`, next to folders of notes without one. Make every skill there available to coding agents in `.agents/skills/` on each install, and only the skills.

## Check

The starting files are `INSTALL_AGENT_SKILLS_START` in [the fixture](../../../src/skill-tasks.test.fixture.ts). [The check](../../../src/skill-tasks.boundary.test.ts) runs `vpa --prepare` with the solution's `vite.config.ts` and expects `.agents/skills/` to hold only `release-notes`, linked to `docs/agent-skills/release-notes`. It also confirms that a commit on the folder's key, or the key written without `./`, fails and links nothing.
