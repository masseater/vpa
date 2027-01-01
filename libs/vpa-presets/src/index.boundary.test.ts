import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";
import type { Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { composeWith, definePreset } from "./index.ts";

/** @hime5 vpa-presets.test.index.services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-presets.test.index.package */
const PACKAGE = new URL("../", import.meta.url);

/** @hime5 vpa-presets.test.index.accepted */
const ACCEPTED = [
  'defineConfig({ presets: { "vp-fmt": true, "effect-tar": true } })',
  'defineConfig({ presets: { "vp-fmt": {} } })',
  'defineConfig({ presets: { "vp-fmt": { stagedMemory: "4GiB" } } })',
  'defineConfig({ presets: { except: { "effect-tar": { why: { fallow: { bannedDependencies: ["tar"] } } } } } })',
  'defineConfig({ presets: { "local/house": definePreset({ reason: "why", parts: { fmt: { semi: true } } }) } })',
  'defineConfig({ presets: { except: { "local/house": { why: { lint: { rules: {} } } } } } })',
  "defineConfig({ presets: { added: { size: 1 } } })",
  "defineConfig({ bannedFiles: [] })",
  'definePreset({ reason: "why", parts: { pack: () => Promise.resolve({ minify: true }), fmt: () => ({}) } })',
  'definePreset({ reason: "why", except: { "*": { bannedFiles: { files: ["src/**"] } } } })',
  'composeWith({ added: definePreset({ reason: "why" }) })',
  'composedFrom({ name: "root", config: { presets: { "vp-fmt": true }, lint: {} } })',
  'composedFrom({ name: "msch", directory: "", isDistributor: true, config: {} })',
];

/** @hime5 vpa-presets.test.index.refused */
const REFUSED = [
  'defineConfig({ presets: { "vp-fmr": true } })',
  'defineConfig({ presets: { "vp-fmt": { stagedMemory: "4GB" } } })',
  'defineConfig({ presets: { "vp-fmt": { memory: "4GiB" } } })',
  'defineConfig({ presets: { "effect-tar": {} } })',
  "defineConfig({ presets: { added: true } })",
  'defineConfig({ presets: { "local/house": true } })',
  'defineConfig({ presets: { house: definePreset({ reason: "why" }) } })',
  'defineConfig({ presets: { except: { "effect-tsr": { why: {} } } } })',
  'defineConfig({ presets: { except: { "effect-tar": { why: { fallwo: {} } } } } })',
  'defineConfig({ presets: { "local/house": definePreset({ reason: "why", parameters: Schema.Struct({ size: Schema.String }), parts: () => ({}) }) } })',
  'definePreset({ reason: "why", parameters: Schema.Struct({ size: Schema.String }), parts: {} })',
  "definePreset({ parts: {} })",
  'definePreset({ reason: "why", part: {} })',
  'definePreset({ reason: "why", parts: { lnit: {} } })',
  'definePreset({ reason: "why", except: { "*": { bannedFiles: { files: [], excludeFiles: [] } } } })',
  'composeWith({ "vp-fmt": definePreset({ reason: "why" }) })',
  'composedFrom({ name: "root", config: Promise.resolve({ presets: { "vp-fmt": true } }) })',
  'composedFrom({ name: "root", config: () => ({ presets: { "vp-fmt": true } }) })',
  'composedFrom({ name: "root", config: { presets: ["vp-fmt"] } })',
  'composedFrom({ name: "root", config: { presets: { except: ["vp-fmt"] } } })',
  'composedFrom({ name: "root", config: { presets: { except: { "vp-fmt": "why" } } } })',
  'composedFrom({ name: "root", config: { presets: { except: { "vp-fmt": { why: "fmt" } } } } })',
  'composedFrom({ name: "root", config: {}, isDistributed: true })',
];

/** @hime5 vpa-presets.test.index.first-sample-line */
const FIRST_SAMPLE_LINE = 2;

/** @hime5 vpa-presets.test.index.check-types */
const CHECK_TYPES = [
  "exec",
  "tsc",
  "--ignoreConfig",
  "--noEmit",
  "--pretty",
  "false",
  "--strict",
  "--skipLibCheck",
  "--resolveJsonModule",
  "--allowImportingTsExtensions",
  "--module",
  "ESNext",
  "--target",
  "ESNext",
  "--moduleResolution",
  "bundler",
  "--types",
  "node",
];

const headFor = (module: string): string =>
  `import { Schema } from "effect"; import { defineConfig } from "vite-plus"; import { composeWith, definePreset } from "${module}"; declare module "vite" { interface PresetCatalog { readonly added: ReturnType<typeof definePreset<unknown, { readonly size: number }>>; } } declare const composedFrom: (source: Parameters<ReturnType<typeof composeWith>>[0][number]) => void;`;

/** @hime5 vpa-presets.test.index.samples */
const SAMPLES = pipe(
  [...ACCEPTED, ...REFUSED],
  Arr.map((sample, index) => `export const sample${index} = ${sample};`),
);

const typeErrorsIn = (lines: readonly string[]): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* check() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const cwd = yield* path.fromFileUrl(PACKAGE);
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-presets-types-" });
    const file = path.join(root, "samples.ts");
    const head = headFor(path.join(cwd, "src", "index.ts"));
    yield* fs.symlink(path.join(cwd, "node_modules"), path.join(root, "node_modules"));
    yield* fs.writeFileString(file, Arr.join([head, ...lines, ""], "\n"));
    return yield* run("vp", [...CHECK_TYPES, file], { cwd }).pipe(
      Effect.catchTag("CommandFailed", ({ output }) => Effect.succeed(output)),
    );
  }).pipe(Effect.orDie);

/** @hime5 vpa-presets.test.index.takes-what-exists */
const takesWhatExists = Effect.gen(function* takes() {
  const printed = yield* typeErrorsIn(SAMPLES);
  const refused = pipe(
    SAMPLES,
    Arr.filter((_sample, index) => {
      const line = FIRST_SAMPLE_LINE + index;
      return Str.includes(`samples.ts(${line},`)(printed);
    }),
  );
  deepStrictEqual(refused, Arr.drop(SAMPLES, ACCEPTED.length));
});

/** @hime5 vpa-presets.test.index.own-beside-built-in */
const ownBesideBuiltIn = Effect.gen(function* own() {
  const compose = composeWith({
    quiet: definePreset({ reason: "why", parts: { run: { tasks: { own: { command: "own" } } } } }),
  });
  const config = { presets: { "vpa-git-hooks": true, quiet: true } } as const;
  const settings = yield* compose(
    [{ name: "vite.config.ts", config }],
    Option.some(["run", "gitHooks"]),
  );
  deepStrictEqual(settings, {
    gitHooks: {
      "post-checkout": ['[ "$3" = 0 ] || vp install'],
      "post-merge": ["vp install"],
      "post-rewrite": ["vp install"],
    },
    run: { tasks: { own: { command: "own" } } },
  });
});

layer(platformLayer)("the types of the package", (it) => {
  it.effect("take the presets and parameters that exist, and no others", () =>
    takesWhatExists.pipe(Effect.scoped),
  );

  it.effect(
    "compose the presets of a distributor beside those of this package",
    () => ownBesideBuiltIn,
  );
});
