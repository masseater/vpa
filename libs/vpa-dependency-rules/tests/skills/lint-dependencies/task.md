# Task: ban a package outside one workspace

The repository must import tests from `vite-plus/test` instead of `vitest`, except in the workspace whose legacy suite still runs on vitest as a dev dependency. Some workspaces must pin exact versions, every workspace must give a dependency one specifier, and peer ranges must meet.

## Check

[The check](../../../src/dependency-rules.test.ts) runs the rules on generated workspaces. It expects `banned` to report a banned package only where `allowed` does not name the workspace and field, `exact-dependencies` to report a range in a listed workspace, `same-specifier` to skip peers, links and pinned dependencies, and `peer-ranges` to report ranges that do not meet.
