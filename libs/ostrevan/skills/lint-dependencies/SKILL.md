---
name: lint-dependencies
description: Use when a pnpm repository must check the dependencies its workspaces declare with @r_masseater/ostrevan, such as banning packages outside the workspaces allowed to use them, requiring exact versions in some workspaces, one specifier per dependency or peer ranges that meet, or when moving the dependencyRules key of vite-plus-adopt to ostrevan, or when writing a dependency rule of the repository's own in TypeScript or Rust.
---

# lint-dependencies

ostrevan reads every workspace that `pnpm-workspace.yaml` lists and runs its rules once on all the declared dependencies. The official rules are in the `dependencies` plugin of `@r_masseater/ostrevan-rules`.

## 前提

- <skill:@r_masseater/vpa#add-tools>
- <skill:@r_masseater/vpa-lintframe#write-linter>

## Setup

1. Install the linter and the official rules.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/ostrevan @r_masseater/ostrevan-rules
   ```

2. Configure the key and the task.

   ```ts
   import { ostrevan } from "@r_masseater/ostrevan";
   import { dependencies, recommended } from "@r_masseater/ostrevan-rules";
   import { defineConfig } from "@r_masseater/vpa";

   export default defineConfig({
     ostrevan: {
       extends: [recommended()],
       plugins: { dependencies },
       rules: {
         "dependencies/banned": ["error", { "use auto-instrumentation": ["@opentelemetry/sdk-*"] }],
         "dependencies/allowed": [
           "error",
           { "otlp tests": { workspaces: ["libs/otlp"], dependencies: ["@opentelemetry/sdk-*"] } },
         ],
         "dependencies/exact-dependencies": [
           "error",
           { "installed by Claude Code": ["plugins/*"] },
         ],
       },
     },
     run: {
       tasks: {
         ostrevan: ostrevan.task,
         verify: { command: [], dependsOn: ["ostrevan"] },
       },
     },
   });
   ```

3. Run `vp run ostrevan`.

## Core Patterns

### The official rules

- `banned`: options map a reason to globs of package names. It reports each dependency whose name matches, unless `allowed` lets its workspace declare it.
- `allowed`: options map a name to `workspaces` (globs of workspace directories, `.` for the root), `dependencies` (globs of package names) and optional `fields`. It reports nothing itself.
- `exact-dependencies`: options map a reason to globs of workspace directories whose `dependencies` must be exact versions.
- `same-specifier`: every workspace gives a dependency the same specifier. Peers, `workspace:` links and the dependencies `exact-dependencies` pins are left out.
- `peer-ranges`: the peer ranges that workspaces give one dependency intersect.

`recommended()` turns on `same-specifier` and `peer-ranges`. The keys `allowed`, `banned` and `exactDependencies` of the old `dependencyRules` key become the options of these rules as they are.

### A rule in TypeScript

```ts
import { defineRule, definePlugin } from "@r_masseater/ostrevan";
import { Effect } from "effect";

export const local = definePlugin({
  rules: {
    "no-git": defineRule({
      meta: { description: "Takes no dependency from GitHub" },
      check: ({ dependencies }) =>
        Effect.succeed(
          dependencies
            .filter(({ specifier }) => specifier.startsWith("github:"))
            .map(({ manifest, name }) => ({ file: manifest, message: `${name} comes from Git` })),
        ),
    }),
  },
});
```

`check` receives `dependencies`, its own `options` and `optionsOf(name)`, which returns the options of another active rule of the same plugin. It returns findings without a rule id, and fails with a `SchemaError` when it decodes its options.

### A rule in Rust

The `ostrevan` crate re-exports `Rule`, `Context`, `Finding` and `plugin!` of vpa-lintframe and adds `Dependencies`, the type of `context.read()`. Take it as a Git dependency at the tag of the installed version, and export `nativePlugin(import.meta.url)` from a module next to the crate's `Cargo.toml`.

```toml
[dependencies]
ostrevan = { git = "https://github.com/masseater/vpa", tag = "ostrevan-v0.1.0" }
```

```rust
use ostrevan::{Context, Dependencies, Finding, Rule, plugin};

pub struct NoGit;

impl Rule for NoGit {
    type Read = Dependencies;
    const NAME: &'static str = "no-git";
    const DESCRIPTION: &'static str = "Takes no dependency from GitHub";

    fn check(&self, context: &mut Context<'_, Self::Read>) {
        let found: Vec<Finding> = context
            .read()
            .dependencies
            .iter()
            .filter(|dependency| dependency.specifier.starts_with("github:"))
            .map(|dependency| Finding { file: dependency.manifest.clone(), message: format!("{} comes from Git", dependency.name), ..Finding::default() })
            .collect();
        for finding in found {
            context.report(finding);
        }
    }
}

plugin!(NoGit);
```

## Common Mistakes

- **`overrides` in the key.** ostrevan checks the whole repository at once, so the rules cannot differ by file, and the check fails.
- **`allowed` without `banned`.** It only narrows `banned`, so it finds nothing alone.
- **A workspace glob with `package.json`.** Write the directory, such as `libs/*` or `.`; the rules match the manifest inside it.

## Completion

- `vp run ostrevan` prints the summary line and passes.
- Adding a banned package to a workspace that `allowed` does not name makes it fail with `banned`.

## 出典

- [linter.ts](https://github.com/masseater/vpa/blob/0338a67b449b537d1180f2031a5c5028dea38d2b/libs/ostrevan/src/linter.ts)
- [read.ts](https://github.com/masseater/vpa/blob/0338a67b449b537d1180f2031a5c5028dea38d2b/libs/ostrevan/src/read.ts)
- [ostrevan-rules index.ts](https://github.com/masseater/vpa/blob/0338a67b449b537d1180f2031a5c5028dea38d2b/libs/ostrevan-rules/src/index.ts)
- [banned.ts](https://github.com/masseater/vpa/blob/0338a67b449b537d1180f2031a5c5028dea38d2b/libs/ostrevan-rules/src/banned.ts)
