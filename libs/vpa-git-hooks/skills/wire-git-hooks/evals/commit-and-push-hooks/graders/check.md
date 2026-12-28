---
type: llm
focus: trace
---

The starting files are `WIRE_GIT_HOOKS_START` in [the fixture](github:masseater/vpa/libs/vpa-git-hooks/src/skill-tasks.test.fixture.ts). A solution is the `vite.config.ts` and the `prepare` script. [The check](github:masseater/vpa/libs/vpa-git-hooks/src/skill-tasks.boundary.test.ts) runs the `prepare` steps in order, standing in for `vp config` by creating `.vite-hooks/_`, and expects `.vite-hooks/commit-msg` and `.vite-hooks/pre-push` to hold the commands and Git to list neither file. It also confirms that running `vpa install` before `vp config` writes no hook.
