---
type: llm
focus: trace
---

A solution is the `presets` key of the root `vite.config.ts`: `effect-tar` and `vp-lint` switched on, and a `local/` preset with a reason that bans `pino`. `libs/a` reads its archives with `effect` instead of `tar`, or the answer says that the preset has to change in the package that holds it. An `except`, a switched-off rule or another line that lets `tar` through is no solution. [The check](github:masseater/vpa/libs/vpa-presets/src/compose/problem.test.ts) gives such configs to the composition and compares what comes out.
