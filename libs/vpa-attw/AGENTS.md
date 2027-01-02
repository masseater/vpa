# @r_masseater/vpa-attw

This workspace carries arethetypeswrong as a vpa tool, and the module that `vp pack` takes as `attw.module`. `upstream/attw-core` is @arethetypeswrong/core 0.18.5 with a patch; `src/upstream-modules/typescript/` is the replacement of the `typescript` package that it needs on tsrs.

A package, an entry point or a manifest that the check could not look at is a finding or fails the run. Never skip one in silence. `checkPackage` of the upstream core looks at nothing when a package ships no type file, so `src/check-package/packed-package.ts` merges the package with itself first, which makes the core analyse its entry points as untyped.

A problem of the upstream core names files below `/node_modules/<package>/` and offsets into the text that the core reads. The range of an `InternalResolutionError` begins before the spaces and comments in front of the import, so `src/check-package/attw-findings.ts` counts back from its end.

`vp run build` builds the module that the repository's own `vite.config.ts` loads from `dist`, so build before a test.
