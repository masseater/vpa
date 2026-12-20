# @r_masseater/ostrevan

This workspace is the dependency linter built on `@r_masseater/vpa-lintframe`. It reads every workspace that `pnpm-workspace.yaml` lists and hands its declared dependencies to the rules, once for the whole repository.

`src/read.ts` is the one definition of what a rule receives. `bin/codegen.ts` writes `crate/src/read.rs` from it, and the `codegen:check` task fails when the Rust file is stale, so change the schemas and run `node bin/codegen.ts` rather than editing the Rust file.

Official rules live in `@r_masseater/ostrevan-rules`, not here.
