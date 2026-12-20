# Tools for vite.config.ts

<img src="logo.svg" alt="Logo" width="256">

Puts tools such as commitlint, textlint, fallow and arethetypeswrong into the `vite.config.ts` of a [Vite+](https://viteplus.dev) repository. Each tool takes its settings from one top-level key of `vite.config.ts` instead of its own config file, runs as a Vite+ task, and reports findings in one shared format, so `vp run verify` runs every check the repository lists.

The packages are published to npm under the `@r_masseater` scope. Each package has a README in its own directory under [`libs/`](libs).

## License

MIT. Each package carries its own `LICENSE`.
