# @r_masseater/vite-plus-adopt

This workspace is `vpa`. It brings outside tools that cannot read `vite.config.ts` themselves, such as fallow, textlint, commitlint and attw, into Vite+: vpa types their sections of `vite.config.ts`, runs them, and reports each of their config files left outside `vite.config.ts`. It also owns its own features: `dependencyRules`, `gitHooks`, `tools`, `skills`, the generated `.git/info/exclude` and the apt packages of `.github/linux-packages.txt`, which `vpa --prepare` installs so that `vp install` alone sets up a cloud session.

A tool the owner writes, such as h56m, y8, wism, fu4 or fumx, is not brought in by vpa. It types its own key of `vite.config.ts` with `declare module "vite"`, its CLI reads that key itself, and it holds the checks on its own settings, such as a config file of its own left outside `vite.config.ts`. vpa does not import or run it.

vpa has no subcommands. One run with no arguments does every configured check.

`fallow` loads `fallow-type-aware` only at the same version, and the companion is published about 46 minutes before `fallow`, so the shared Renovate preset `renovate.json` groups both as `fallow` with `minimumGroupSize: 2`. Give any other pair of packages that must move together the same rule in this preset, never in a repository's own Renovate config.

- Fold every root config file that a tool can read from `vite.config.ts` into it. Delete the config files of markdownlint and fallow. `renovate.json` stays, because the Mend app reads it. Install binaries in `postinstall` and allow them with pnpm `allowBuilds`, and never download them at run time. Put `attw` in the same package.
- Group in the shared Renovate preset the versions that must move together: each `@effect/tsgo` with the `oxlint-tsgolint` it pins (oxlint stays at the exact version vite-plus pins), vitest packages with vite-plus, and the better-auth family (`better-auth`, `@better-auth/**`, `auth`). `upstream.effect` of tsrs-effect must equal the catalog `@effect/tsgo`.
