# Task: one check run from vite.config.ts

The repository is a pnpm workspace with `libs/app` and `libs/legacy`. It keeps textlint settings in `.textlintrc.json` and commitlint settings in `commitlint.config.mjs`, and `vite.config.ts` exports an empty object.

Make `vpa` the only place these settings live, so that one `vpa` run checks the commit messages and the Markdown files. Also make that run fail when a workspace declares `vitest`, because tests import from `vite-plus/test`, except for the `devDependencies` of `libs/legacy`, whose suite still runs on vitest.

## Check

The starting files are `CONFIGURE_CHECKS_START` in [the fixture](../../../src/skill-tasks.test.fixture.ts). [The check](../../../src/skill-tasks.boundary.test.ts) applies a solution, commits it, and expects:

- `vpa` passes on the result;
- `vpa` fails with a `banned` finding once `libs/app` depends on `vitest`;
- `vpa` fails with `type-empty` once a commit has no type.

It also confirms that keeping the old config files, or banning `vitest` without the exception, fails.
