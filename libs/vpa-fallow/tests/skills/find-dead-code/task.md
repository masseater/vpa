# Task: dead code from vp run

The repository adds fallow through vpa. Run it as a task of `vp run`, so that unused code fails the check and a clean repository passes.

## Check

[The check](../../../src/fallow-check.boundary.test.ts) runs the check in repositories with the real `fallow` and with stand-ins for its failures. It expects each finding once, a pass when fallow finds nothing, a finding for each file or setting that fallow left out, a failure with the message of fallow when it refuses the config, and a `not-installed` finding when `node_modules/.bin/fallow` is missing.
