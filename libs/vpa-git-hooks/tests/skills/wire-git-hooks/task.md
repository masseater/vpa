# Task: Git hooks from vite.config.ts

The repository uses Vite+, vpa and vpa-commitlint, and has no Git hooks yet. Lint each commit message with `vpa-commitlint` when the commit is made, and run `vp run verify` before each push. Every clone must get the hooks from `vp install`.

## Check

The starting files are `WIRE_GIT_HOOKS_START` in [the fixture](../../../src/skill-tasks.test.fixture.ts). A solution is the `vite.config.ts` and the `prepare` script. [The check](../../../src/skill-tasks.boundary.test.ts) runs the `prepare` steps in order, standing in for `vp config` by creating `.vite-hooks/_`, and expects `.vite-hooks/commit-msg` and `.vite-hooks/pre-push` to hold the commands and Git to list neither file. It also confirms that running `vpa install` before `vp config` writes no hook.
