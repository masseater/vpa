# @r_masseater/vite-plus-adopt

This workspace is `vpa`. It brings outside checks such as h56m into Vite+ and runs every check with one command.

`vpa ci` is the only subcommand, and it writes to `.github/` instead of checking. Do not add more. One run with no arguments does every configured check.

`fallow` loads `fallow-type-aware` only at the same version, and the companion is published about 46 minutes before `fallow`, so the shared Renovate preset `renovate.json` groups both as `fallow` with `minimumGroupSize: 2`. Give any other pair of packages that must move together the same rule in this preset, never in a repository's own Renovate config.

- Fold every root config file that a tool can read from `vite.config.ts` into it. Delete the config files of markdownlint and fallow. `renovate.json` stays, because the Mend app reads it. Install binaries in `postinstall` and allow them with pnpm `allowBuilds`, and never download them at run time. Put `attw` in the same package. (owner, 2026-11-07)
- Group in the shared Renovate preset the versions that must move together: each `@effect/tsgo` with the `oxlint-tsgolint` it pins (oxlint stays at the exact version vite-plus pins), vitest packages with vite-plus, and the better-auth family (`better-auth`, `@better-auth/**`, `auth`). `upstream.effect` of tsrs-effect must equal the catalog `@effect/tsgo`. Fix a new finding from a tsgo bump in the code, never by turning the rule off.
