import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Exit, FileSystem, Path, Record as Rec } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { loadSection } from "./config.ts";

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

layer(fixtureLayer)("loading vite.config.ts", (it) => {
  it.effect("reads a custom section of vite.config.ts", () => readsACustomSection);

  it.effect("fails when the section is missing", () => failsWhenTheSectionIsMissing);

  it.effect("fails when there is no vite.config file", () => failsWithoutAConfigFile);
});
