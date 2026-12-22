---
name: find-dead-code
description: Use when a Vite+ repository must find unused files, exports and dependencies, duplicated code and security candidates with fallow configured in the fallow key of vite.config.ts, through @r_masseater/vpa-fallow, or when moving a .fallowrc.json or fallow.toml into vite.config.ts, or when vpa-fallow reports that fallow is not installed or that a run failed without a finding.
---

# find-dead-code

`vpa-fallow` writes the `fallow` key to a temporary `.fallowrc.json` and runs fallow four times with `--fail-on-issues`: `--skip dupes`, `dead-code --no-production`, `dupes` and `security`. It reports each SARIF result as a finding.

## 前提

- <skill:@r_masseater/vpa#add-tools>

## Setup

1. Install the tool and fallow, which it runs as a command.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-fallow fallow
   ```

2. Add the settings and the task. The key takes the fields of a `.fallowrc.json`.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import { fallow } from "@r_masseater/vpa-fallow";

   export default defineConfig({
     fallow: { production: true, rules: { "unused-files": "error" } },
     run: {
       tasks: {
         fallow: fallow().task,
         verify: { command: [], dependsOn: ["fallow"] },
       },
     },
   });
   ```

3. Delete `.fallowrc.json`, `.fallowrc.jsonc`, `fallow.toml` and `.fallow.toml`.

## Common Mistakes

- **Running the binary outside `vp run`.** fallow is found on `PATH`, and `vp run` puts `node_modules/.bin` there. Without it the run reports `not-installed`.
- **Upgrading fallow without fallow-type-aware.** fallow reads only the same version of its companion. The Renovate preset `github>masseater/vpa//libs/vpa-fallow/renovate` raises the two together.

## Completion

- `vp run fallow` passes.
- A new file that nothing imports is reported as `fallow/unused-file`.

## 出典

- [fallow-check.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-fallow/src/fallow-check.ts)
- [renovate.json](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-fallow/renovate.json)
