# Task: Git hooks from vite.config.ts

The repository uses Vite+ and vpa, and has no Git hooks yet. Lint each commit message with commitlint when the commit is made, and scan the staged changes for secrets before each commit. Every clone must get the hooks from `vp install`.

## Check

The starting files are `WIRE_GIT_HOOKS_START` in [the fixture](../../../src/skill-tasks.test.fixture.ts). A solution is the `vite.config.ts` and the `prepare` script. [The check](../../../src/skill-tasks.boundary.test.ts) runs the `prepare` steps in order, standing in for `vp config` by creating `.vite-hooks/_`, and expects `.vite-hooks/commit-msg` and `.vite-hooks/pre-commit` to hold the vpa commands and Git to list neither file. It also confirms that running `vpa --prepare` before `vp config` writes no hook.
