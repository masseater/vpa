---
type: llm
focus: trace
---

A solution is the `presets` key of the root `vite.config.ts` and of `libs/a/vite.config.ts`. [The check](github:masseater/vpa/libs/vpa-presets/src/composed-settings.boundary.test.ts) composes such presets and exceptions and gives the result to the real tools. Oxlint reports in each file exactly what is asked for there, and fallow reports `tar` everywhere but in `libs/a`, with the reason of the preset.
