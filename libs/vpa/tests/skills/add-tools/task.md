# Task: one tool's settings in vite.config.ts

The repository runs a vpa tool whose key is `words` and keeps a `.wordsrc` file for it. Move what the tool needs into the `words` key of `vite.config.ts` so that the tool reports the banned word it is given and nothing else stands in for the key.

## Check

[The check](../../../src/run-tool.boundary.test.ts) defines the `words` tool and runs it on a repository built from each solution. It expects the findings of the key's settings, and it shows that keeping `.wordsrc`, settings of the wrong shape and settings that leave the tool nothing to check each fail the run.
