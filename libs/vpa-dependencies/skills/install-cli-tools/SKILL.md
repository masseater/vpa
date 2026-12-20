---
name: install-cli-tools
description: Use when a Vite+ repository needs a command-line binary that is not an npm package, such as one published as a GitHub release archive or an SDK tarball on a vendor's download site, pinned by version and checksum and linked into node_modules/.bin so vp run and vp exec find it, with the tools section of vite.config.ts and @r_masseater/vite-plus-adopt. Use it in place of mise or a manual download step, and when vpa reports unlinked-tool, a sha256 mismatch against vpa-lock.json, or that a tool needs assets or a base URL.
---

# install-cli-tools

`tools` in `vite.config.ts` names each binary and its version. `vpa --prepare` picks the archive for the current platform, downloads it, checks or records its sha256 in `vpa-lock.json`, unpacks it into `~/.cache/vpa/tools/` and links the executables into `node_modules/.bin`. Every `vpa` run then fails with `unlinked-tool` while a declared executable is missing from `node_modules/.bin`.

## Setup

1. Put `vpa --prepare` in `prepare`.

   ```json
   {
     "scripts": {
       "prepare": "vpa --prepare"
     }
   }
   ```

2. Declare the tools.

   ```ts
   import type {} from "@r_masseater/vite-plus-adopt";
   import { defineConfig } from "vite-plus";

   export default defineConfig({
     tools: {
       "open-telemetry/weaver": { version: "0.28.0" },
       "open-telemetry/opentelemetry-collector-releases": {
         version: "0.166.0",
         bin: ["otelcol"],
       },
     },
   });
   ```

3. Run `vpa --prepare`. It prints `Linked <n> tools into node_modules/.bin` and writes `vpa-lock.json` next to `vite.config.ts`. Commit `vpa-lock.json`.

## Core Patterns

### A GitHub release

The key is `owner/repo`, and the release must be tagged `v<version>`. With no `assets`, vpa lists the release through the GitHub API (with `GITHUB_TOKEN` or `GH_TOKEN` when set) and picks the asset by operating system, architecture, C library (glibc on Linux, MSVC on Windows) and an archive format `tar` unpacks, preferring a name that starts with a binary of `bin` or the repository name. It pins the sha256 GitHub publishes for every platform at once, so later installs on other platforms need no API call.

`bin` lists the executables to link and defaults to the repository name. When the archive's binary has another name, as `otelcol` above, set `bin`; otherwise prepare fails with `<name> is not in the archive unpacked at ...`.

### Name the asset yourself

Give `assets` for a release where vpa picks the wrong file or finds none (`no asset of <tool> v<version> fits <platform>`). It maps a platform (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win32-x64`) to a file name, and `{version}` in the name becomes `version`. A platform missing from `assets` skips the tool there.

### A download site that is not a GitHub release

A key without an owner needs both `base`, the URL that holds the files, and `assets`.

```ts
import type {} from "@r_masseater/vite-plus-adopt";
import { defineConfig } from "vite-plus";

export default defineConfig({
  tools: {
    dotnet: {
      version: "11.0.100",
      base: "https://builds.dotnet.microsoft.com/dotnet/Sdk/{version}",
      assets: {
        "linux-x64": "dotnet-sdk-{version}-linux-x64.tar.gz",
        "darwin-arm64": "dotnet-sdk-{version}-osx-arm64.tar.gz",
      },
    },
  },
});
```

The URL is `<base>/<asset>` with `{version}` replaced in both, here `https://builds.dotnet.microsoft.com/dotnet/Sdk/11.0.100/dotnet-sdk-11.0.100-linux-x64.tar.gz`.

### Updating a version

Change `version` and run `vpa --prepare`; the new URL has no lock entry yet, so vpa records its sha256. The Renovate preset `github>masseater/ecosystems//libs/vite-plus-adopt/renovate` raises `version` of each GitHub key and of `dotnet`. Review the new lock entries in the same change.

## Common Mistakes

- **A key without an owner and no `assets`.** vpa cannot list a release for it and fails with `<name> needs "assets", because only a GitHub release lists its assets`. A `base` without `assets` fails the same way.
- **`bin` as a string.** It is a non-empty list; `bin: "otelcol"` fails with `vite.config "tools": ...`. So does any unknown key, such as `url`.
- **Not committing `vpa-lock.json`, or editing it to silence a mismatch.** Without the file each clone trusts whatever it downloads first. When a download no longer matches its entry, vpa fails with `<url> has sha256 <actual>, but vpa-lock.json pins <pinned>`: the file behind the URL changed, so find out why before replacing the entry.
- **An asset that is not an archive.** vpa unpacks every asset with `tar` (bsdtar on Windows and macOS, which also reads `.zip`); a bare executable cannot be unpacked.
- **Running an update command that skips `prepare`.** The package manager may delete the links from `node_modules/.bin`; `vpa` then reports `unlinked-tool`. Run `vpa --prepare` again.

Set `VPA_TOOLS=false` (or `0`, `off`) for a job that needs none of the tools: prepare skips them and the `tools` check is skipped.

## Completion

- `vpa --prepare` prints `Linked <n> tools into node_modules/.bin`, and `vp exec <bin> --version` prints the declared version.
- `vpa-lock.json` has an entry for each downloaded URL and is committed.
- A plain `vpa` run shows `✓ tools`.

## 出典

- [README](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/README.md)
- [config/tools.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/config/tools.ts)
- [plan.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-tools/plan.ts)
- [resolve-asset.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-tools/resolve-asset.ts)
- [install-tools.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-tools/install-tools.ts)
- [linked-check.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-tools/linked-check.ts)
- [plan.test.ts](https://github.com/masseater/ecosystems/blob/1d3bb83167ae97c8823d06ca779ba56b0f84759d/libs/vite-plus-adopt/src/install-tools/plan.test.ts)
