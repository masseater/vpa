---
name: write-dependency-rules
description: Use when a pnpm repository needs a dependency check of its own that the official ostrevan rules do not have, such as refusing dependencies taken from Git or a naming rule for workspaces, written as an ostrevan rule in TypeScript or in Rust, or when such a rule must read the options of another rule of its plugin.
---

# write-dependency-rules

An ostrevan rule receives every dependency that the workspaces of the repository declare, once for the whole repository, and returns its findings. Rules sit in plugins in the `ostrevan` key next to the official ones.

## 前提

- <skill:@r_masseater/vpa-lintframe#write-linter>

## Setup

1. Write the plugin in a module of the repository.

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
               .map(({ manifest, name }) => ({
                 file: manifest,
                 message: `${name} comes from Git`,
               })),
           ),
       }),
     },
   });
   ```

2. Add it to the key and turn the rule on.

   ```ts
   ostrevan: {
     plugins: { local },
     rules: { "local/no-git": "error" },
   },
   ```

3. Run `vp run ostrevan`.

## Core Patterns

### What a rule receives

`check` receives `dependencies`, its own `options` and `optionsOf(name)`, which returns the options of another active rule of the same plugin. Each dependency has the `manifest` that declares it, its `field`, `name` and `specifier`. A rule returns findings without a rule id, and fails with a `SchemaError` when it decodes its options.

### A rule in Rust

The `ostrevan` crate re-exports `Rule`, `Context`, `Finding` and `plugin!` and adds `Dependencies`, the type of `context.read()`. Take it as a Git dependency at the tag of the installed version, and export `nativePlugin(import.meta.url)` from a module next to the crate's `Cargo.toml`.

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

- **Writing the rule id into a finding.** ostrevan sets `<plugin>/<rule>` on every finding and the type leaves `rule` out, so a finding that names it does not compile.
- **Reading `package.json` files in the rule.** ostrevan has read the manifests of every workspace that `pnpm-workspace.yaml` lists; take them from `dependencies`.
- **A crate pinned to another tag than the installed version.** The addon fails to load with the two versions in the message.

## Completion

- `vp run ostrevan` reports the rule's findings next to the official rules.
- A Rust rule's id appears in the same findings as the TypeScript rules.

## 出典

- [index.ts](https://github.com/masseater/vpa/blob/5beadc40365b68dee0a93491b732d6db070896e2/libs/ostrevan/src/index.ts)
- [linter.ts](https://github.com/masseater/vpa/blob/5beadc40365b68dee0a93491b732d6db070896e2/libs/ostrevan/src/linter.ts)
- [read.ts](https://github.com/masseater/vpa/blob/5beadc40365b68dee0a93491b732d6db070896e2/libs/ostrevan/src/read.ts)
