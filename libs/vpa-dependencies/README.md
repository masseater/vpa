# @r_masseater/vpa-dependencies

<img src="https://raw.githubusercontent.com/masseater/vpa/main/logo.svg" alt="Logo" width="128">

Installs command-line binaries pinned in the `dependencies` key of `vite.config.ts`, and the apt packages of `.github/linux-packages.txt`, on `vpa install`.

This is a personal project by masseater. It is unofficial and has no affiliation with [Vite+](https://viteplus.dev) or [VoidZero](https://voidzero.dev).

## Core Concepts

- **Pin**: a tool named by its repository with an exact version, under the `dependencies` key.
- **Checksum**: an archive is installed only with its pinned sha256, which stands beside the version in `sha256` or is recorded in `vpa-lock.json` by the first download.
- **Install**: `vpa install` downloads the pinned binaries and installs the apt packages of `.github/linux-packages.txt`.

## Usage

Requires Node.js 26.13.1 or later and Vite+ 1.10 or later.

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

```ts
// vite.config.ts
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

```sh
vp install
```

## Skills

The package ships an agent skill in `skills/`. Add `permissions: { "@r_masseater/vpa-dependencies": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links it into the skill directories of your agents.

- [install-cli-tools](skills/install-cli-tools/SKILL.md)
