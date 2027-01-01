# Tools for vite.config.ts

Follow `mstyle`, a skill in the `mstyle` plugin of [masseater/agent-plugins](github:masseater/agent-plugins) that says which skills to load in each situation. The project settings of Claude Code enable that plugin and `mstyle-principles`, and `vp install` puts the other skills in `.agents/skills/`.

Each workspace has its own AGENTS.md describing it and the rules that apply only there. Read it before changing that workspace.

This repository holds the base package that puts tools in the `vite.config.ts` of a Vite+ repository, the packages of the tools it carries (commitlint, textlint, fallow, attw, git hooks, CLI and apt dependencies, agent skills), the presets that set several of these tools at once, the frame that linters built as such tools share, and the linter for JSON, YAML and Markdown whose readers other linters build on. [masseater/ecosystems](github:masseater/ecosystems) and the linter repositories use it only through npm.

## Tech stack

The base stack is TypeScript 7, Effect and Vite+.

## Commands

- `vp run verify` runs every check in this repository except the tests. The pre-push hook and the stop hook run it.
- `vp run ci` runs verify and every test. The `verify` workflow runs it on each push to main; tests do not run before a push.
- To run one test, run `vp test run <file>` in that package's directory.
- After a change, run `vp run -r test` at the repository root. A package whose inputs did not change takes its result from the cache.
- Leave versions alone in a pull request. On each push to main, the `release` workflow runs `msch publish dispatch`, which starts the `publish` workflow for every workspace whose version is not out yet and whose dependencies are out with no change since their release, and `msch publish propose`, which opens or updates the release pull request that raises the versions of the workspaces changed since their last release, by Conventional Commits. To publish one workspace by hand, dispatch `publish` on main with its directory under `libs/`.

## Rules

- Build every check of the repository into msch. Do not create checks anywhere else.
- Do not write the owner's email address in this repository.
- A directory under `libs/` is named after its npm package, so `libs/<name>` is `@r_masseater/<name>`.
- The base package imports no tool. A tool package imports the base package and nothing from another tool, and a linter also imports `vpa-lintframe`. `vpa-presets` imports types from the tools whose keys its presets write, and nothing else from them.
