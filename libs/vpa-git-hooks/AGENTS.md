# @r_masseater/vpa-git-hooks

This workspace carries Git hooks as a vpa tool that only installs. `vpa install` writes each list of the `gitHooks` key of `vite.config.ts` to `.vite-hooks/<hook>`. It has no binary.

`prePush` is a function that msch calls from its `--pre-push` flag; it is not a check.
