# Dependency rules

The `dependencies` check reads every `package.json` of the pnpm workspace (the root and the `packages` globs of `pnpm-workspace.yaml`) and every field `dependencies`, `devDependencies`, `peerDependencies` and `optionalDependencies` in them. Each finding names the manifest it comes from.

```ts
import type {} from "@r_masseater/vite-plus-adopt";
import { defineConfig } from "vite-plus";

export default defineConfig({
  dependencyRules: {
    banned: {
      "Import tests from vite-plus/test": ["vitest", "@vitest/*"],
    },
    allowed: {
      "The legacy suite still runs on vitest": {
        workspaces: ["libs/legacy"],
        dependencies: ["vitest"],
        fields: ["devDependencies"],
      },
    },
    exactDependencies: {
      "The CLI ships its dependencies as they were tested": ["apps/cli"],
    },
  },
});
```

## How each rule decides

- `banned` maps a reason to package-name globs. Every matching declaration fails as `banned`, in any field, with the reason in the message.
- `allowed` maps a reason to exceptions to `banned`. A declaration is exempt only when its manifest is in one of `workspaces` (globs of workspace folders, `.` for the root, `./` prefix optional), its name matches one of `dependencies`, and its field is in `fields`. Without `fields`, the exception covers every field, including `dependencies` that ship to users.
- `exactDependencies` maps a reason to workspace globs whose `dependencies` must be exact versions such as `2.1.1`. A range, a `catalog:` or a tag fails as `exact-dependencies`. Other fields are not checked.

## Findings without a rule

These run whenever the section exists:

- `same-specifier`: two manifests declare the same package outside `peerDependencies` with different specifiers. `workspace:` specifiers and the `dependencies` of `exactDependencies` workspaces are left out. Use one specifier everywhere, such as `catalog:`.
- `peer-ranges`: two `peerDependencies` ranges of the same package do not intersect, so no single version satisfies every workspace.
