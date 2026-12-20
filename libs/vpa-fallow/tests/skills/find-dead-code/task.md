# Task: dead code from vp run

The repository adds fallow through vpa. Run it as a task of `vp run`, so that the binary in `node_modules/.bin` is found and a clean repository passes.

## Check

[The check](../../../src/fallow-check.boundary.test.ts) runs the check in repositories with a stand-in `fallow`. It expects the findings fallow prints, a pass when fallow exits cleanly, and a `not-installed` finding when `fallow` is not on `PATH`, which is what running the binary outside `vp run` gives.
