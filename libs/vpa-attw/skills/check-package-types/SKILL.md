---
name: check-package-types
description: Use when the published types of the npm packages in a Vite+ repository must be checked with arethetypeswrong on tsrs, without installing @arethetypeswrong/core or typescript, either as the vpa-attw check over every public package or inside vp pack through the attw option. Also use when vpa-attw reports NoResolution, UntypedResolution, FalseESM, FalseCJS, CJSResolvesToESM, wildcard-entry, unreadable-manifest or another attw problem, or when ignoring resolutions or problems.
---

# check-package-types

`@r_masseater/vpa-attw` runs the checks of `@arethetypeswrong/core` on tsrs, the Rust port of TypeScript. The `vpa-attw` check packs every package that Git lists and that is not private with `vp pm pack`, and reports each problem of each entry point. `@r_masseater/vpa-attw/module` has the API of `@arethetypeswrong/core` for the `attw` option of `vp pack`.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Install the tool.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-attw
   ```

2. Add the task after the builds, because `vp pm pack` packs what is on disk.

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

3. Delete `.attw.json`, the config file of the `attw` command.

## Core Patterns

### What is checked

The check reads the packed package, so `publishConfig` counts and a file that `files` leaves out is missing. It covers each `package.json` that Git lists, unless the package is private or has no name or version. Arguments after the command limit it to the packages whose `package.json` they lead to. A path that leads to none, such as a private package or a folder inside a package, fails the run and is named.

| In the package                                                                     | Result                                                   |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------- |
| An entry point without types, also when the package ships no types at all          | `attw/UntypedResolution`                                 |
| An entry point that resolves to no file, or a library that names no entry point    | `attw/NoResolution`                                      |
| An entry point with a wildcard that stands for scripts                             | `attw/wildcard-entry`, because its types are not checked |
| A `package.json` that cannot be read                                               | `attw/unreadable-manifest`                               |
| An entry point whose files are all neither scripts nor JSON, such as a style sheet | Left out                                                 |
| No entry point, and only a command or no scripts                                   | Nothing to report                                        |

arethetypeswrong [explains the other kinds](https://github.com/arethetypeswrong/arethetypeswrong.github.io/tree/47d16fbb15d26baf209194b0440c363c79360bfa/docs/problems).

### Reading a finding

Each problem is one finding. Its message names where the problem is and the resolutions that show it, and ends with the sentence and the page with which arethetypeswrong explains the kind.

| Kind                                                                         | Where the problem is                                                             |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `NoResolution`, `UntypedResolution`, `CJSResolvesToESM`, `FallbackCondition` | `entry point "./other"`                                                          |
| `FalseESM`, `FalseCJS`, `FalseExportDefault`, `MissingExportEquals`          | `dist/index.d.cts for dist/index.cjs`, the type file and the script              |
| `NamedExports`                                                               | `one, two in dist/index.d.cts for dist/index.cjs`, with the exports first        |
| `InternalResolutionError`                                                    | `"./gone.js" in dist/index.d.mts:2:27`, the import and its file, line and column |
| `UnexpectedModuleSyntax`, `CJSOnlyExportsDefault`                            | `dist/index.cjs:2:1`                                                             |

The finding points at that file on disk, which Git may ignore. It points at the file without the line when the line is longer than 500 characters, and at `package.json` when the problem is one of an entry point or the file has changed since it was packed.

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

`ignoreResolutions` drops the problems that only the named resolutions show (`node10`, `node16-cjs`, `node16-esm`, `bundler`); without the key these are `node10` and `node16-cjs`, for packages that ship only ES modules. `ignoreProblems` drops problem kinds such as `FalseExportDefault`.

## Completion

- `vp run attw` passes.
- Pointing one `exports` entry at a missing `.d.mts` makes it report the problem.

## 出典

- [attw-check.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-attw/src/attw-check.ts)
- [settings.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-attw/src/settings.ts)
- [attw.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-attw/src/attw.ts)
