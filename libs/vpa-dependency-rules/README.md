# @r_masseater/vpa-dependency-rules

Checks the dependencies that the workspaces of a pnpm repository declare, from the `dependencyRules` key of `vite.config.ts`, as a vpa tool: banned packages with their allowed exceptions, exact versions in some workspaces, one specifier per dependency, and peer ranges that meet.

```sh
vp add -D @r_masseater/vpa @r_masseater/vpa-dependency-rules
```

## Skills

- [lint-dependencies](skills/lint-dependencies/SKILL.md)
