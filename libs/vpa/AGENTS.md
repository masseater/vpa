# @r_masseater/vpa

This workspace is the base of vpa. It decides how a tool sits in the `vite.config.ts` of a Vite+ repository and how every tool reports: `defineConfig`, `defineTool`, `runTool`, the shape and output of a finding, the checks every tool fails on, and `vpa install`.

Import no tool here. The tools import this workspace and nothing from each other. A rule that only one tool needs goes into that tool.

Keep the output of a finding in one place, `src/diagnostic.ts`, in the shape of Oxlint: rule, file, line and column, the line itself, and one summary line per run.
