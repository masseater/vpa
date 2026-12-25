---
name: install-cli-tools
description: Use when a Vite+ repository needs a command-line binary that is not an npm package, such as one published as a GitHub release archive or an SDK tarball on a vendor's download site, pinned by version and checksum and linked into node_modules/.bin so vp run and vp exec find it, with the dependencies key of vite.config.ts and @r_masseater/vpa-dependencies, which also installs the apt packages listed in .github/linux-packages.txt. Use it in place of mise or a manual download step, and when vpa install reports a sha256 mismatch against vpa-lock.json or vite.config.ts, that a tool has no sha256 for a platform, that vpa-lock.json cannot be read, that a tool needs assets or a base URL, or that an archive has no executable file of the name.
---

# install-cli-tools

`dependencies` in `vite.config.ts` names each binary and its version. `vpa install` picks the archive for the current platform, downloads it, checks its sha256, unpacks it into `~/.cache/vpa/tools/` and links the executables into `node_modules/.bin`. The first install records the sha256 in `vpa-lock.json`, unless it stands beside the version.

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

3. Run `vp install`. It prints `Linked <n> tools into node_modules/.bin` and writes `vpa-lock.json` next to `vite.config.ts`. Commit `vpa-lock.json`. When a tool fails, the others are still linked and pinned, and the install then fails with the message of each failed tool.

## Core Patterns

### A GitHub release

The key is `owner/repo`, and the release must be tagged `v<version>`. With no `assets`, the tool takes the asset that `vpa-lock.json` pins for this version. When none is pinned, it lists the release through the GitHub API (with `GITHUB_TOKEN` or `GH_TOKEN` when set) and pins the sha256 GitHub publishes for every platform at once, so later installs on other platforms need no API call. When the API refuses, it follows the file name pinned for the newest other version.

It picks among the archives `tar` unpacks whose name says the operating system, and passes over a name that says only another architecture. A name that says none counts as x64 on Linux and as every architecture on macOS and Windows. It prefers, in this order, a name that starts with a binary of `bin`, then with the repository name; a name that says the architecture; a build that is not for debugging; glibc on Linux and MSVC on Windows; `.tar.gz`, or `.zip` on Windows; and the shorter name.

`bin` lists the executables to link and defaults to the repository name. When the archive's binary has another name, as `otelcol` above, set `bin`; otherwise the install fails with `<tool>@<version> has no executable file <bin> in its archive, unpacked at ...`. Of several executables with the same name, the one that lies highest in the archive is linked. Two tools cannot link the same name: the install fails and names both.

### Name the asset yourself

Give `assets` for a release where the tool picks the wrong file or finds none (`no asset of <tool> v<version> fits <platform>`). It maps a platform (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win32-x64`) to a file name, and `{version}` in the name becomes `version`. A platform missing from `assets` skips the tool there.

### Write the sha256 yourself

Give `sha256` in settings that many repositories share, so that every repository and every machine compares its download with the same value. It maps a platform to the sha256 of the archive that the tool downloads there.

```ts
import { defineConfig } from "@r_masseater/vpa";
import "@r_masseater/vpa-dependencies";

export default defineConfig({
  dependencies: {
    "open-telemetry/weaver": {
      version: "0.30.0",
      assets: {
        "linux-x64": "weaver-x86_64-unknown-linux-gnu.tar.xz",
        "darwin-arm64": "weaver-aarch64-apple-darwin.tar.xz",
      },
      sha256: {
        "linux-x64": "2df1261d2418029ca881d90eb1409a1d187d0f807b0b5f2ca8569c7ff5eb7791",
        "darwin-arm64": "2b9bd11dcaba8c77ad5d1d03cfdc6ff65ca0c86f2cc8d6ae113d457dae9df8a8",
      },
    },
  },
});
```

- The tool is installed only from an archive with the value of the platform. A platform without a value fails with `<tool> has no "sha256" for <platform>`, and nothing is downloaded.
- `assets` and `sha256` name the same platforms. When a platform stands in only one of them, the install fails on every platform, not only on that one.
- Write `assets` too when CI installs the tool. Without it, a machine whose cache lacks the archive asks the GitHub API for the file name, and the API allows few requests without a token.
- `vpa-lock.json` has no part in such a tool. The install removes the entries that the file still holds for its releases, unless a tool without `sha256` reads them too, and it removes the file when no entry is left. Commit that change.

Take the values from the release. This prints the ones GitHub publishes for all files at once; a vendor's download site has them on its page or in a checksum file.

```sh
gh api repos/open-telemetry/weaver/releases/tags/v0.30.0 --jq '.assets[] | "\(.digest) \(.name)"'
```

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

On Linux outside CI, `vpa install` also installs the packages listed one per line in `.github/linux-packages.txt` with apt, as root or with `sudo -n`. It waits up to two minutes while another apt runs. When it may not act as root, it fails with the `sudo apt-get install` command to run by hand. CI installs the same file before dependencies, so a job and a local clone get the same packages.

### Updating or removing a tool

Change `version` and run `vpa install`; the new URL has no lock entry yet, so the tool records its sha256. Review the new lock entries in the same change. In a tool with `sha256`, change `version` and every value together, because the old values fit no archive of the new version.

The Renovate preset `github>masseater/vpa//libs/vpa-dependencies/renovate` raises `version` of each GitHub key and of `dotnet`. In the same pull request it raises each `sha256` of a GitHub key without `base`, when the file has the same name in the new release apart from the version. Values that it leaves behind fail at the install, so write them into its pull request. It reads only tools whose first key is `version`.

Delete a tool's entry and run `vpa install` to remove its links from `node_modules/.bin`. Keep `dependencies: {}` for that run when it was the last tool.

## Common Mistakes

- **A key without an owner and no `assets`.** The tool cannot list a release for it and fails with `<name> needs "assets", because only a GitHub release lists its assets`. A `base` without `assets` fails the same way.
- **`bin` as a string.** It is a non-empty list; `bin: "otelcol"` fails with `vite.config.ts の dependencies の形が合わない`. So does any unknown key, such as `url`.
- **Not committing `vpa-lock.json`, or editing it to silence a mismatch.** Without the file each clone trusts whatever it downloads first. When a download no longer matches its entry, the tool fails with `<url> has sha256 <actual>, but vpa-lock.json pins <pinned>`: the file behind the URL changed, so find out why before deleting the entry. The tool never replaces an entry by itself.
- **Copying the value from a mismatch.** A download that does not have the value in `sha256` fails with `<url> has sha256 <actual>, but "sha256" of <tool> for <platform> in vite.config "dependencies" pins <expected>`. After a change of `version`, write the values that the release publishes. Under an unchanged version the file behind the URL changed, so find out why.
- **A merge conflict in `vpa-lock.json`.** While the file cannot be read, only tools with `sha256` are installed, and the install fails with `vpa-lock.json cannot be read, so its pins can be neither checked nor changed`. Keep the entries of both sides.
- **An asset that is not an archive.** The tool unpacks every asset with `tar` (bsdtar on Windows and macOS, which also reads `.zip`); a bare executable cannot be unpacked.
- **Running an update command that skips `prepare`.** The package manager may delete the links from `node_modules/.bin`, and the binary is then missing. Run `vpa install` again.

Set `VPA_TOOLS=false` (or `0`, `off`) for a job that needs none of the binaries: `vpa install` skips them.

## Completion

- `vpa install` prints `Linked <n> tools into node_modules/.bin`, and `vp exec <bin> --version` prints the declared version.
- `vpa-lock.json` has an entry for each downloaded URL of a tool without `sha256` and is committed. It is gone when every tool has `sha256`.

## 出典

- [settings.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-dependencies/src/settings.ts)
- [plan.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-dependencies/src/install-tools/plan.ts)
- [resolve-asset.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-dependencies/src/install-tools/resolve-asset.ts)
- [install-tools.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-dependencies/src/install-tools/install-tools.ts)
- [linux-packages.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-dependencies/src/install-linux-packages/linux-packages.ts)
- [plan.test.ts](https://github.com/masseater/vpa/blob/dd75d529de09cacdd0f9dd0ecc0402ab2d194a50/libs/vpa-dependencies/src/install-tools/plan.test.ts)
