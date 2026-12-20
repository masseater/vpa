---
name: install-cli-tools
description: Use when a Vite+ repository needs a command-line binary that is not an npm package, such as one published as a GitHub release archive or an SDK tarball on a vendor's download site, pinned by version and checksum and linked into node_modules/.bin so vp run and vp exec find it, with the dependencies key of vite.config.ts and @r_masseater/vpa-dependencies, which also installs the apt packages listed in .github/linux-packages.txt. Use it in place of mise or a manual download step, and when vpa install reports a sha256 mismatch against vpa-lock.json or that a tool needs assets or a base URL.
---

# install-cli-tools

`dependencies` in `vite.config.ts` names each binary and its version. `vpa install` picks the archive for the current platform, downloads it, checks or records its sha256 in `vpa-lock.json`, unpacks it into `~/.cache/vpa/tools/` and links the executables into `node_modules/.bin`.

## Setup

1. Install the tool and put `vpa install` in `prepare`.

   ```sh
   vp add -D @r_masseater/vpa @r_masseater/vpa-dependencies
   ```

   ```json
   {
     "scripts": {
       "prepare": "vpa install"
     }
   }
   ```

2. Import the tool and declare the binaries.

   ```ts
   import { defineConfig } from "@r_masseater/vpa";
   import "@r_masseater/vpa-dependencies";

   export default defineConfig({
     dependencies: {
       "open-telemetry/weaver": { version: "0.28.0" },
       "open-telemetry/opentelemetry-collector-releases": {
         version: "0.166.0",
         bin: ["otelcol"],
       },
     },
   });
   ```

3. Run `vp install`. It prints `Linked <n> tools into node_modules/.bin` and writes `vpa-lock.json` next to `vite.config.ts`. Commit `vpa-lock.json`.

## Core Patterns

### A GitHub release

The key is `owner/repo`, and the release must be tagged `v<version>`. With no `assets`, the tool lists the release through the GitHub API (with `GITHUB_TOKEN` or `GH_TOKEN` when set) and picks the asset by operating system, architecture, C library (glibc on Linux, MSVC on Windows) and an archive format `tar` unpacks, preferring a name that starts with a binary of `bin` or the repository name. It pins the sha256 GitHub publishes for every platform at once, so later installs on other platforms need no API call.

`bin` lists the executables to link and defaults to the repository name. When the archive's binary has another name, as `otelcol` above, set `bin`; otherwise prepare fails with `<name> is not in the archive unpacked at ...`.

### Name the asset yourself

Give `assets` for a release where the tool picks the wrong file or finds none (`no asset of <tool> v<version> fits <platform>`). It maps a platform (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win32-x64`) to a file name, and `{version}` in the name becomes `version`. A platform missing from `assets` skips the tool there.

### A download site that is not a GitHub release

A key without an owner needs both `base`, the URL that holds the files, and `assets`.

```ts
import { defineConfig } from "@r_masseater/vpa";
import "@r_masseater/vpa-dependencies";

export default defineConfig({
  dependencies: {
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

### apt packages

On Linux outside CI, `vpa install` also installs the packages listed one per line in `.github/linux-packages.txt` with apt. CI installs the same file before dependencies, so a job and a local clone get the same packages.

### Updating a version

Change `version` and run `vpa install`; the new URL has no lock entry yet, so the tool records its sha256. The Renovate preset `github>masseater/vpa//libs/vpa-dependencies/renovate` raises `version` of each GitHub key and of `dotnet`. Review the new lock entries in the same change.

## Common Mistakes

- **A key without an owner and no `assets`.** The tool cannot list a release for it and fails with `<name> needs "assets", because only a GitHub release lists its assets`. A `base` without `assets` fails the same way.
- **`bin` as a string.** It is a non-empty list; `bin: "otelcol"` fails with `vite.config.ts の dependencies の形が合わない`. So does any unknown key, such as `url`.
- **Not committing `vpa-lock.json`, or editing it to silence a mismatch.** Without the file each clone trusts whatever it downloads first. When a download no longer matches its entry, the tool fails with `<url> has sha256 <actual>, but vpa-lock.json pins <pinned>`: the file behind the URL changed, so find out why before replacing the entry.
- **An asset that is not an archive.** The tool unpacks every asset with `tar` (bsdtar on Windows and macOS, which also reads `.zip`); a bare executable cannot be unpacked.
- **Running an update command that skips `prepare`.** The package manager may delete the links from `node_modules/.bin`, and the binary is then missing. Run `vpa install` again.

Set `VPA_TOOLS=false` (or `0`, `off`) for a job that needs none of the binaries: `vpa install` skips them.

## Completion

- `vpa install` prints `Linked <n> tools into node_modules/.bin`, and `vp exec <bin> --version` prints the declared version.
- `vpa-lock.json` has an entry for each downloaded URL and is committed.

## 出典

- [settings.ts](https://github.com/masseater/vpa/blob/fcc91d038b394d1d536a64afde2298e5f2ed4014/libs/vpa-dependencies/src/settings.ts)
- [plan.ts](https://github.com/masseater/vpa/blob/fcc91d038b394d1d536a64afde2298e5f2ed4014/libs/vpa-dependencies/src/install-tools/plan.ts)
- [resolve-asset.ts](https://github.com/masseater/vpa/blob/fcc91d038b394d1d536a64afde2298e5f2ed4014/libs/vpa-dependencies/src/install-tools/resolve-asset.ts)
- [install-tools.ts](https://github.com/masseater/vpa/blob/fcc91d038b394d1d536a64afde2298e5f2ed4014/libs/vpa-dependencies/src/install-tools/install-tools.ts)
- [linux-packages.ts](https://github.com/masseater/vpa/blob/fcc91d038b394d1d536a64afde2298e5f2ed4014/libs/vpa-dependencies/src/install-linux-packages/linux-packages.ts)
- [plan.test.ts](https://github.com/masseater/vpa/blob/fcc91d038b394d1d536a64afde2298e5f2ed4014/libs/vpa-dependencies/src/install-tools/plan.test.ts)
