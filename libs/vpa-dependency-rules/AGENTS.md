# @r_masseater/vpa-dependency-rules

This workspace carries the `dependencyRules` check of vite-plus-adopt as a vpa tool, with the same settings. It reads every workspace that `pnpm-workspace.yaml` lists and checks all their declared dependencies at once.

`src/dependency-rules.ts` decides the findings, and its oracle test in `src/dependency-rules.test.ts` holds the laws of `banned`, `allowed`, `exact-dependencies`, `same-specifier` and `peer-ranges`.
