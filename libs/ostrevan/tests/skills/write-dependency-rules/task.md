# Task: refuse dependencies from Git

The repository must not take a dependency from GitHub. Write an ostrevan rule in TypeScript that reports the dependencies another rule of its plugin names, and a rule in Rust that reports every `github:` specifier.

## Check

[The check](../../../src/linter.boundary.test.ts) runs ostrevan with each plugin on a repository of three workspaces. It expects the TypeScript rule to report the root and `libs/a` manifests through `optionsOf`, and the Rust rule from [the test plugin](../../../test-plugin/src/lib.rs) to report only `libs/a`.
