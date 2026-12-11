import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Option, Path, Record as Rec, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { toolsLinkedCheck } from "./linked-check.ts";

/** @hime5 vite-plus-adopt.test.linked-check.fixture-services */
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

/** @hime5 vite-plus-adopt.test.linked-check.platform */
const PLATFORM = `${process.platform}-${process.arch}`;

/** @hime5 vite-plus-adopt.test.linked-check.config */
const config = lines(
  "export default {",
  "  tools: {",
  `    "owner/demo": { version: "1.2.3", assets: { "${PLATFORM}": "demo-{version}.tar.gz" } },`,
  "  },",
  "};",
);

const reportFor = Effect.fn("reportFor")(function* reportFor(
  files: Readonly<Record<string, string>>,
) {
  const root = yield* directoryWith(files);
  return yield* toolsLinkedCheck({ root, config: {}, range: "HEAD" });
});

/** @hime5 vite-plus-adopt.test.linked-check.flags-missing-link */
const flagsMissingLink = Effect.gen(function* flagsMissingLink() {
  const report = yield* reportFor({ "vite.config.ts": config });
  const valid = pipe(
    report,
    Option.map((found) => found.valid),
  );
  deepStrictEqual(valid, Option.some(false));
});

/** @hime5 vite-plus-adopt.test.linked-check.passes-linked-tool */
const passesLinkedTool = Effect.gen(function* passesLinkedTool() {
  const report = yield* reportFor({
    "vite.config.ts": config,
    "node_modules/.bin/demo": "#!/bin/sh\n",
  });
  deepStrictEqual(report, Option.some({ valid: true, findings: [] }));
});

/** @hime5 vite-plus-adopt.test.linked-check.skips-without-tools */
const skipsWithoutTools = Effect.gen(function* skipsWithoutTools() {
  const report = yield* reportFor({ "vite.config.ts": "export default {};\n" });
  deepStrictEqual(report, Option.none());
});

layer(fixtureLayer)("toolsLinkedCheck", (it) => {
  it.effect(
    "reports a tool whose binary is missing from node_modules/.bin",
    () => flagsMissingLink,
  );

  it.effect("passes when every tool binary is linked", () => passesLinkedTool);

  it.effect("does nothing when vite.config has no tools", () => skipsWithoutTools);
});
