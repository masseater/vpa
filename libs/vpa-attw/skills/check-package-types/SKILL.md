---
name: check-package-types
description: Use when the published types of the npm packages in a Vite+ repository must be checked with arethetypeswrong on tsrs, without installing @arethetypeswrong/core or typescript, either as the vpa-attw check over every public package or inside vp pack through the attw option. Also use when vpa-attw reports NoResolution, FalseESM, FalseCJS, CJSResolvesToESM or another attw problem, or when ignoring resolutions or problems.
---

# check-package-types

`@r_masseater/vpa-attw` runs the checks of `@arethetypeswrong/core` on tsrs, the Rust port of TypeScript. The `vpa-attw` check packs every package that Git lists and that is not private with `npm pack`, and reports each problem of each entry point. `@r_masseater/vpa-attw/module` has the API of `@arethetypeswrong/core` for the `attw` option of `vp pack`.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Install the tool.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-attw
   ```

2. Add the task after the builds, because `npm pack` packs what is on disk.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import { attw } from "@r_masseater/vpa-attw";

   export default defineConfig({
     attw: { ignoreResolutions: ["node10", "node16-cjs"] },
     run: {
       tasks: {
         attw: { ...attw().task, dependsOn: [{ task: "build", from: "dependencies" }] },
         verify: { command: [], dependsOn: ["attw"] },
       },
     },
   });
   ```

## Core Patterns

### Inside vp pack

```ts
import * as attw from "@r_masseater/vpa-attw/module";
import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: { attw: { module: attw, profile: "esm-only", level: "error" } },
});
```

Set `level: "error"`; with the default `warn` a broken `exports` map is only printed and can still be published.

### Ignoring

`ignoreResolutions` drops whole resolutions (`node10`, `node16-cjs`, `node16-esm`, `bundler`); without the key `node10` and `node16-cjs` are dropped, for packages that ship only ES modules. `ignoreProblems` drops problem kinds such as `FalseExportDefault`.

## Completion

- `vp run attw` passes.
- Pointing one `exports` entry at a missing `.d.mts` makes it report the problem.

## 出典

- [attw-check.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-attw/src/attw-check.ts)
- [settings.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-attw/src/settings.ts)
- [attw.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-attw/src/attw.ts)
