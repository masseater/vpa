# @r_masseater/vpa

This workspace is the base of vpa. It decides how a tool sits in the `vite.config.ts` of a Vite+ repository and how every tool reports: `defineConfig`, `defineTool`, `commandOf`, the shape of a finding, the checks every tool fails on, and `vpa install`.

Import no tool here. The tools import this workspace and nothing from each other. A rule that only one tool needs goes into that tool.

The binaries start with `start` and print findings with `reportFindings`, both from `@r_masseater/node-repo`. Print nothing here.
