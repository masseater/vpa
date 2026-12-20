# @r_masseater/vite-plus-adopt

`vpa` is a CLI that brings secret scanning with h56m, commitlint, textlint, fallow, agent skill installation and pinned command-line tools into Vite+. Write their settings and your dependency rules in `vite.config.ts`, and `vpa` reads them from there.
Running `vpa` once with no arguments runs every configured check in parallel and prints the results together: each failing check by name, its findings grouped by rule, and under each rule the file and line of every finding.
For commitlint, textlint and fallow configured in `vite.config.ts`, `vpa` also fails on their own config files left in the repository, such as `.textlintrc.json`, `commitlint.config.ts`, `.fallowrc.jsonc` or a `commitlint` field in `package.json`.
It also bundles @arethetypeswrong/core running on TypeScript 7 alone.
For vertical slices, module trees and other structure rules, use [wism](https://www.npmjs.com/package/@r_masseater/wism).

## Published to

- npm: [@r_masseater/vite-plus-adopt](https://www.npmjs.com/package/@r_masseater/vite-plus-adopt)

## Usage

```sh
vp add -D @r_masseater/vite-plus-adopt @r_masseater/h56m/presets
```

```ts
import { betterleaks } from "@r_masseater/h56m/presets";
import type {} from "@r_masseater/vite-plus-adopt";
import { defineConfig } from "vite-plus";

export default defineConfig({
  commitlint: { extends: ["@commitlint/config-conventional"] },
  dependencyRules: {
    banned: { "Import tests from vite-plus/test": ["vitest", "@vitest/*"] },
  },
  h56m: {
    extend: { path: betterleaks },
    filter: 'matchesAny(finding.line, [`\\bCF_BEACON_TOKEN = "[0-9a-f]{32}"`])',
    ignoredSecrets: ["<SHA-256 of the secret>"],
  },
  textlint: {
    ignores: ["CHANGELOG.md"],
    rules: { "preset-ja-technical-writing": true },
  },
  fallow: { production: true, rules: { "unused-files": "error" } },
  run: { tasks: { vpa: { command: "vpa", cache: false } } },
});
```

`import type {} from "@r_masseater/vite-plus-adopt"` types the keys vpa reads (`commitlint`, `dependencyRules`, `fallow`, `gitHooks`, `h56m`, `skills`, `textlint` and `tools`) on `defineConfig`.
textlint checks the Markdown files Git tracks. To check other files too, list their globs (`files`) and the settings for them in `textlint.sources`. `presets` work there as well.
`filterModules` takes textlint filter rules as modules, such as `{ comments: commentsFilter }`, and `filters: { comments: true }` turns one on, so the repository does not have to install them for textlint to find them. With `reportUnusedDirectives: true`, a `textlint-disable` comment that hides no message is an error. The check lints a file with a disable comment a second time without the filters.
`pluginModules` takes textlint plugins as modules in the same way, and `plugins: { name: true }` turns one on. A plugin given this way parses its extensions before the built-in Markdown and text plugins do.

List the commands of each Git hook in `gitHooks`, such as `{ "pre-push": ["vpa --pre-push", "vp run verify"] }`, and `vpa --prepare` writes them to `.vite-hooks/` and keeps them out of Git. `vpa --pre-push` merges new commits of the default branch and the pushed branch from `origin` and stops the push, so the next push sends the merged tree.

On Linux outside CI, `vpa --prepare` also installs with `apt-get` the packages listed one a line in `.github/linux-packages.txt` that are not installed yet, through `sudo -n` when it does not run as root, and fails when `apt-get` fails. CI leaves them to its own setup.

## Agent skills

List GitHub repositories and commits in `skills`, and `vpa --prepare` puts their skills in `.agents/skills/`. Skills are picked by the `name` in `SKILL.md`, and `"all"` picks every skill under `root`. `root` takes one folder or a list of folders, for a repository that keeps skills in several places.

```ts
export default defineConfig({
  skills: {
    "masseater/skills": {
      commit: "40c8069607f259ab20d7cfee82f7c29b29fc65ad",
      root: ["plugins/mstyle/skills", "plugins/mstyle-principles/skills"],
      skills: "all",
    },
    "cloudflare/skills": { commit: "…", root: "skills", skills: ["cloudflare"] },
    "./docs/skills": { skills: "all" },
  },
});
```

`vpa --prepare` leaves alone the links that pnpm made into `.agents/skills/`, which `.gitignore` there lists in its `# pnpm` block, and fails when a declared skill has the same name as one of them. pnpm links the skills that approved dependencies ship, so list in `skills` only what no dependency ships.

Fetched skills are stored read-only in `~/.cache/vpa/skills/` (under `XDG_CACHE_HOME`, or `LOCALAPPDATA` on Windows), and `.agents/skills/` points to them with symbolic links (junctions on Windows). A commit is fetched once per machine and shared by every worktree. Private repositories are fetched with `GITHUB_TOKEN`. When neither archive download works, vpa fetches the commit with `git fetch --depth=1`.

A key starting with `./` is a folder in this repository. It takes no commit and points directly to the folders under it that contain `SKILL.md`.

Put `vpa --prepare` in `prepare`. To let Renovate update the commits and the tool versions, extend this preset in `renovate.json`.

```json
{ "extends": ["github>masseater/ecosystems//libs/vite-plus-adopt/renovate"] }
```

## Command-line tools

Name the tools in `tools`, and `vpa --prepare` downloads them, checks their sha256 and links their binaries into `node_modules/.bin`, where `vp run` and `vp exec` find them. This replaces mise for tools that ship as archives.

```ts
export default defineConfig({
  tools: {
    "open-telemetry/weaver": { version: "0.28.0" },
    "open-telemetry/opentelemetry-collector-releases": { version: "0.166.0", bin: ["otelcol"] },
    dotnet: {
      version: "11.0.100",
      base: "https://builds.dotnet.microsoft.com/dotnet/Sdk/{version}",
      assets: { "linux-x64": "dotnet-sdk-{version}-linux-x64.tar.gz" },
    },
  },
});
```

- The key is `owner/repo` of the GitHub release, tagged `v<version>`. vpa picks the asset for each platform from the names in the release, as mise and ubi do: the operating system, the architecture, the C library (glibc on Linux, MSVC on Windows) and an archive that `tar` unpacks, preferring a name that starts with a binary of `bin` or the repository name.
- `assets` maps a platform (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win32-x64`) to an asset name, for a release vpa picks wrongly and for a key that is not a GitHub release. A tool with `assets` and no asset for the current platform is skipped. A key without an owner needs `base`, the URL that holds the assets, and `assets`. `{version}` in `base` and in an asset name is replaced by `version`, and a GitHub key downloads from `https://github.com/<owner>/<repo>/releases/download/v<version>/<asset>`.
- `bin` lists the executables to link. It defaults to the repository name. Windows gets `.cmd` launchers, because linking an `.exe` there needs the symbolic link privilege. Archives are unpacked with `tar`, which is bsdtar on Windows and macOS and reads `.zip` and `.tar.xz` too.
- `vpa-lock.json` next to `vite.config.ts` pins the sha256 of each asset by its URL. A URL without an entry is recorded when it is first downloaded, and a download that no longer matches its entry fails. Commit the file.
- vpa takes the asset of a version from `vpa-lock.json` first and lists the release through the GitHub API only when the lock has none for the platform, with `GITHUB_TOKEN` or `GH_TOKEN` when one is set. A listing pins the asset of every platform with the sha256 GitHub publishes. Where the API cannot be reached, vpa follows the locked asset of another version of the same tool, with the version in its name replaced.
- Tools are stored in `~/.cache/vpa/tools/`, keyed by version, platform and checksum, and shared by every worktree. Set `VPA_TOOLS=false` to skip them, for a job that needs none.
- A `tools` section in the `vite.config.ts` of a workspace works with `vpa --prepare` run in that workspace. It links into that workspace's `node_modules/.bin`.

The Renovate preset updates `version` of each GitHub key and of `dotnet`. A new version has no entry in `vpa-lock.json` yet, so `vpa --prepare` records it.

## Replacement for @arethetypeswrong/core

`@r_masseater/vite-plus-adopt/attw` provides the same API as [@arethetypeswrong/core][attw] 0.18.5, on tsrs, the Rust port of TypeScript 7.1, alone.
Pass it to `pack.attw.module`, and the same checks run without installing `@arethetypeswrong/core`.

```ts
import * as attw from "@r_masseater/vite-plus-adopt/attw";
import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    attw: { module: attw, profile: "esm-only", level: "error" },
  },
});
```

[attw]: https://github.com/arethetypeswrong/arethetypeswrong.github.io/tree/main/packages/core

## License

MIT. The licenses of the original packages bundled in `dist/attw.mjs` are in `THIRD-PARTY-NOTICES`.
