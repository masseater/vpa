# Task: types for every entry point before publishing

The repository publishes an ES module package whose `exports` gives `types` and `default` for `.`. Check the packed package with `vpa-attw` so that an entry point whose types file is missing fails the run, and a problem kind the repository accepts can be dropped in the `attw` key.

## Check

[The check](../../../src/attw-check.boundary.test.ts) packs a fixture package from a new repository and checks it. It expects no finding when `types` points at the shipped `.d.mts`, an `attw/FallbackCondition` finding when it points at a missing file, and no finding for that case once `ignoreProblems` names the kind.
