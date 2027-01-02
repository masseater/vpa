# @r_masseater/vpa-presets

This workspace defines what a preset is, composes presets and the settings of a repository into the config that Vite+ and the tools read (`src/compose/`), and holds the presets that need nothing but Vite+ and the vpa tools (`src/presets/`). A preset that needs a check, a rule or a plugin of another package belongs into that package.

[How presets are composed](skills/choose-presets/references/composition.md) states what `src/compose/` and `src/compose/overlapping-globs/` do, and the laws in the tests prove it. Change the text, the law and the code together.

It takes the types of the tools whose keys its presets write, with `import type` and an optional peer dependency each. It imports no value from another tool.

Load as little as possible, because every read of a `vite.config.ts` pays for it. A preset imports only `definePreset` and what its parameters need; a value that is large or has to be looked up is a function in `parts`.

When a glob means different things to two readers of the settings, refuse it for all instead of teaching it to one place.
