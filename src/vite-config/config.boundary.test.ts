import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { resolvedViteConfigIn } from "@r_masseater/node-repo/vite-config";
import { Array as Arr, Effect, Exit, FileSystem, Option, Path, Record as Rec } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { loadSection, loadViteConfig } from "./config.ts";

/** @hime5 vite-plus-adopt.test.config.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs
      .makeTempDirectoryScoped({ prefix: "vite-plus-adopt-" })
      .pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

/** @hime5 vite-plus-adopt.test.config.config-source */
const CONFIG = lines(
  "export default {",
  '  dependencyRules: { banned: { reason: ["left-pad"] } },',
  '  lint: { rules: { "eslint/no-console": "error" } },',
  "};",
);

/** @hime5 vite-plus-adopt.test.config.reads-custom-section */
const readsACustomSection = Effect.gen(function* readsACustomSection() {
  const root = yield* directoryWith({ "vite.config.ts": CONFIG });
  const section = yield* loadSection(root, "dependencyRules");
  deepStrictEqual(section, {
    banned: { reason: ["left-pad"] },
  });
});

/** @hime5 vite-plus-adopt.test.config.fails-on-missing-section */
const failsWhenTheSectionIsMissing = Effect.gen(function* failsWhenTheSectionIsMissing() {
  const root = yield* directoryWith({ "vite.config.ts": CONFIG });
  const exit = yield* Effect.exit(loadSection(root, "h56m"));
  assertTrue(Exit.isFailure(exit));
});

/** @hime5 vite-plus-adopt.test.config.fails-without-config-file */
const failsWithoutAConfigFile = Effect.gen(function* failsWithoutAConfigFile() {
  const root = yield* directoryWith({ "package.json": "{}" });
  const exit = yield* Effect.exit(loadSection(root, "h56m"));
  assertTrue(Exit.isFailure(exit));
});

/** @hime5 vite-plus-adopt.test.config.shares-process-cache */
const sharesSharedViteConfigCache = Effect.gen(function* sharesSharedViteConfigCache() {
  const root = yield* directoryWith({ "vite.config.ts": CONFIG });
  const loaded = yield* loadViteConfig(root);
  const shared = yield* resolvedViteConfigIn(root).pipe(Effect.orDie);
  assertTrue(Option.isSome(shared));
  if (Option.isSome(shared)) {
    strictEqual(loaded, shared.value);
  }
});

/** @hime5 vite-plus-adopt.test.config.fails-on-broken-config */
const failsOnBrokenConfig = Effect.gen(function* failsOnBrokenConfig() {
  const root = yield* directoryWith({ "vite.config.ts": "export default {;\n" });
  const error = yield* Effect.flip(loadViteConfig(root));
  strictEqual(error.kind, "tool-failed");
});

layer(fixtureLayer)("loading vite.config.ts", (it) => {
  it.effect("reads a custom section of vite.config.ts", () => readsACustomSection);

  it.effect("fails when the section is missing", () => failsWhenTheSectionIsMissing);

  it.effect("fails when there is no vite.config file", () => failsWithoutAConfigFile);

  it.effect(
    "shares resolvedViteConfigIn cache with @r_masseater/node-repo",
    () => sharesSharedViteConfigCache,
  );

  it.effect("fails with tool-failed when vite.config cannot be loaded", () => failsOnBrokenConfig);
});
