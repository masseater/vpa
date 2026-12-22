import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { attwCheck } from "./attw-check.ts";
import type { Settings } from "./settings.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-attw.test.attw-check.fixture-services */
type FixtureServices = ToolServices | Scope.Scope;

/** @hime5 vpa-attw.test.attw-check.attw-timeout */
const ATTW_TIMEOUT = 120_000;

/** @hime5 vpa-attw.test.attw-check.one-package */
const ONE_PACKAGE = 1;

const manifestOf = (types: string): string =>
  `{ "name": "fixture-package", "version": "0.0.0", "type": "module", "exports": { ".": { "types": "${types}", "default": "./index.mjs" } } }\n`;

const packageWith = (types: string): Readonly<Record<string, string>> => ({
  "package.json": manifestOf(types),
  "index.mjs": "export const one = 1;\n",
  "index.d.mts": "export declare const one: 1;\n",
});

const git = (root: string, args: readonly string[]): Effect.Effect<number, never, ToolServices> =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) => spawner.exitCode(ChildProcess.make("git", args, { cwd: root }))),
    Effect.orDie,
  );

const repositoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-attw-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => fs.writeFileString(path.join(root, file), source),
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* git(root, ["init", "-q"]);
    yield* git(root, ["add", "."]);
    return root;
  });

const checked = (
  types: string,
  settings: Settings,
): Effect.Effect<Outcome, ToolError, FixtureServices> =>
  repositoryWith(packageWith(types)).pipe(
    Effect.flatMap((root) =>
      attwCheck({ key: "attw", root, configFiles: [], settings, arguments: [] }),
    ),
  );

const rulesOf = (outcome: Outcome): readonly string[] =>
  pipe(
    outcome.findings,
    Arr.map(({ rule }) => rule),
    Arr.dedupe,
  );

/** @hime5 vpa-attw.test.attw-check.passes */
const passes = Effect.gen(function* passes() {
  const outcome = yield* checked("./index.d.mts", {});
  deepStrictEqual(outcome.files, ONE_PACKAGE);
  deepStrictEqual(outcome.findings, []);
});

/** @hime5 vpa-attw.test.attw-check.reports */
const reports = Effect.gen(function* reports() {
  const outcome = yield* checked("./missing.d.mts", {});
  assertTrue(Arr.contains(rulesOf(outcome), "attw/FallbackCondition"));
});

/** @hime5 vpa-attw.test.attw-check.ignores */
const ignores = Effect.gen(function* ignores() {
  const outcome = yield* checked("./missing.d.mts", { ignoreProblems: ["FallbackCondition"] });
  deepStrictEqual(outcome.findings, []);
});

/** @hime5 vpa-attw.test.attw-check.reads-publish-config */
const readsPublishConfig = Effect.gen(function* readsPublishConfig() {
  const root = yield* repositoryWith({
    ...packageWith("./index.d.mts"),
    "package.json":
      '{ "name": "fixture-package", "version": "0.0.0", "type": "module", "packageManager": "pnpm@12.29.0", "exports": { ".": "./src/index.ts" }, "publishConfig": { "exports": { ".": { "types": "./index.d.mts", "default": "./index.mjs" } } } }\n',
  });
  const outcome = yield* attwCheck({
    key: "attw",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  deepStrictEqual(outcome.findings, []);
});

/** @hime5 vpa-attw.test.attw-check.skips-styles */
const skipsStyles = Effect.gen(function* skipsStyles() {
  const root = yield* repositoryWith({
    ...packageWith("./index.d.mts"),
    "package.json":
      '{ "name": "fixture-package", "version": "0.0.0", "type": "module", "packageManager": "pnpm@12.29.0", "exports": { ".": "./src/index.ts", "./kit.css": "./src/kit.css" }, "publishConfig": { "exports": { ".": { "types": "./index.d.mts", "default": "./index.mjs" }, "./kit.css": "./kit.css" } } }\n',
    "kit.css": ":root {}\n",
  });
  const outcome = yield* attwCheck({
    key: "attw",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  deepStrictEqual(outcome.findings, []);
});

/** @hime5 vpa-attw.test.attw-check.skips-unversioned */
const skipsUnversioned = Effect.gen(function* skipsUnversioned() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repositoryWith(packageWith("./index.d.mts"));
  yield* fs.makeDirectory(path.join(root, "fixtures"));
  yield* fs.writeFileString(
    path.join(root, "fixtures", "package.json"),
    '{ "name": "unversioned-fixture" }\n',
  );
  yield* git(root, ["add", "."]);
  const outcome = yield* attwCheck({
    key: "attw",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  deepStrictEqual(outcome, { files: ONE_PACKAGE, findings: [] });
});

layer(fixtureLayer)("attwCheck", (it) => {
  it.effect(
    "leaves out a package.json without a version, which npm cannot publish",
    () => Effect.scoped(skipsUnversioned),
    { timeout: ATTW_TIMEOUT },
  );

  it.effect(
    "leaves out the entry points that are not code, such as style sheets",
    () => Effect.scoped(skipsStyles),
    { timeout: ATTW_TIMEOUT },
  );

  it.effect(
    "checks the manifest that publishConfig gives the published package",
    () => Effect.scoped(readsPublishConfig),
    { timeout: ATTW_TIMEOUT },
  );

  it.effect("passes a package whose entry points have types", () => Effect.scoped(passes), {
    timeout: ATTW_TIMEOUT,
  });

  it.effect("reports an entry point whose types are missing", () => Effect.scoped(reports), {
    timeout: ATTW_TIMEOUT,
  });

  it.effect("drops the problem kinds that ignoreProblems names", () => Effect.scoped(ignores), {
    timeout: ATTW_TIMEOUT,
  });
});
