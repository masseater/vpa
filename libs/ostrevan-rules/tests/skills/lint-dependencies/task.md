# Task: ban a package outside one workspace

The repository must use auto-instrumentation instead of `@opentelemetry/sdk-*`, except in the workspace that tests the OTLP exporter. Some workspaces must pin exact versions, every workspace must give a dependency one specifier, and peer ranges must meet.

## Check

[The check](../../../src/rules.test.ts) runs the official rules on the dependencies of fixture workspaces. It expects `banned` to report the SDK only in the workspace that `allowed` does not name, `exact-dependencies` to report a range in a listed workspace, `same-specifier` to skip peers, links and pinned dependencies, and `peer-ranges` to report ranges that do not meet.
