---
name: lint-dependencies
description: Use when a pnpm repository must check the dependencies its workspaces declare with the dependencyRules key of @r_masseater/vpa-dependency-rules, such as banning packages outside the workspaces allowed to use them, requiring exact versions in some workspaces, one specifier per dependency or peer ranges that meet, or when vpa-dependency-rules reports banned, exact-dependencies, same-specifier or peer-ranges.
---

# lint-dependencies

`@r_masseater/vpa-dependency-rules` reads every `package.json` of the pnpm workspace (the root and the `packages` globs of `pnpm-workspace.yaml`) and every field `dependencies`, `devDependencies`, `peerDependencies` and `optionalDependencies` in them, and checks them all at once. Each finding names the manifest it comes from.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Install the tool.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-dependency-rules
   ```

2. Configure the key and the task.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import { dependencyRules } from "@r_masseater/vpa-dependency-rules";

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
     run: {
       tasks: {
         dependencyRules: dependencyRules.task,
         verify: { command: [], dependsOn: ["dependencyRules"] },
       },
     },
   });
   ```

3. Run `vp run dependencyRules`.

## Core Patterns

### Rules from the key

- `banned` maps a reason to package-name globs. Every matching declaration fails as `banned`, in any field, with the reason in the message.
- `allowed` maps a reason to exceptions to `banned`. A declaration is exempt only when its manifest is in one of `workspaces` (globs of workspace folders, `.` for the root, `./` prefix optional), its name matches one of `dependencies`, and its field is in `fields`. Without `fields`, the exception covers every field, including `dependencies` that ship to users.
- `exactDependencies` maps a reason to workspace globs whose `dependencies` must be exact versions such as `2.1.1`. A range, a `catalog:` or a tag fails as `exact-dependencies`. Other fields are not checked.

### Findings without a rule

These run whenever the key exists:

- `same-specifier`: two manifests declare the same package outside `peerDependencies` with different specifiers. `workspace:` specifiers and the `dependencies` of `exactDependencies` workspaces are left out. Use one specifier everywhere, such as `catalog:`.
- `peer-ranges`: two `peerDependencies` ranges of the same package do not intersect, so no single version satisfies every workspace.

## Common Mistakes

- **`allowed` without `banned`.** It only narrows `banned`, so it finds nothing alone.
- **A workspace glob with `package.json`.** Write the directory, such as `libs/*` or `.`; the check matches the manifest inside it.
- **`allowed` without `fields` for a test-only package.** The exception then also lets the package into `dependencies`, which ships to users. Name `devDependencies`.

## Completion

- `vp run dependencyRules` prints the summary line and passes.
- Adding a banned package to a workspace that `allowed` does not name makes it fail with `banned`.

## 出典

- [dependency-rules.ts](https://github.com/masseater/vpa/blob/5491132d96b365e36e623e329715dd717a77b1d1/libs/vpa-dependency-rules/src/dependency-rules.ts)
- [settings.ts](https://github.com/masseater/vpa/blob/5491132d96b365e36e623e329715dd717a77b1d1/libs/vpa-dependency-rules/src/settings.ts)
