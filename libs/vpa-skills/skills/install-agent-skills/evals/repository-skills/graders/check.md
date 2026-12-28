---
type: llm
focus: trace
---

The starting files are `INSTALL_AGENT_SKILLS_START` in [the fixture](github:masseater/vpa/libs/vpa-skills/src/skill-tasks.test.fixture.ts). [The check](github:masseater/vpa/libs/vpa-skills/src/skill-tasks.boundary.test.ts) runs `vpa install` with the solution's `vite.config.ts` and expects `.agents/skills/` to hold only `release-notes`, linked to `docs/agent-skills/release-notes`. It also confirms that a commit on the folder's key, or the key written without `./`, fails and links nothing.
