# attw on tsrs

`@r_masseater/vite-plus-adopt/attw` has the API of `@arethetypeswrong/core` 0.18.5 and runs it on tsrs, the Rust port of TypeScript 7.1, so `vp pack` checks the published types without installing `@arethetypeswrong/core` or `typescript`. It is separate from `vpa`: it runs when the workspace is packed.

```ts
import * as attw from "@r_masseater/vite-plus-adopt/attw";
import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    attw: { module: attw, profile: "esm-only", level: "error" },
  },
});
```

- Set `level: "error"`, which makes `vp pack` exit with code 1 on a problem. With the default `warn`, the problems are only printed unless `failOnWarn` is on, so a broken `exports` map can still be published.
- `profile` selects the resolutions that count: `esm-only` ignores `node10` and `node16-cjs`, for a package that ships only ES modules.
- The attw entry imports `tsrs`, `@andrewbranch/untar.js`, `@loaderkit/resolve`, `cjs-module-lexer`, `fflate` and `validate-npm-package-name`, which this package lists only as optional peer dependencies. Install them in the workspace that packs, or loading the entry fails with a missing module.

Completion: `vp pack` prints `No problems found` for attw. To see the check fail, point one `exports` entry of `package.json` at a missing `.d.mts` and pack again; with `level: "error"` it prints the problem and exits with code 1.
