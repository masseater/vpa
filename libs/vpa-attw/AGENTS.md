# @r_masseater/vpa-attw

This workspace carries arethetypeswrong as a vpa tool, and the module that `vp pack` takes as `attw.module`. `upstream/attw-core` is @arethetypeswrong/core 0.18.5 with a patch; `src/typescript/` is the replacement of the `typescript` package that it needs on tsrs.

`vp run build` builds the module that the repository's own `vite.config.ts` loads from `dist`, so build before a test.
