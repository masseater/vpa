---
type: llm
focus: trace
---

[The check](github:masseater/vpa/libs/vpa-fallow/src/check-project/fallow-check.boundary.test.ts) runs the check in repositories with the real `fallow` and with stand-ins for its failures. It expects each finding once, a pass when fallow finds nothing, a finding for each file or setting that fallow left out, a failure with the message of fallow when it refuses the config, and a `not-installed` finding when `node_modules/.bin/fallow` is missing.
