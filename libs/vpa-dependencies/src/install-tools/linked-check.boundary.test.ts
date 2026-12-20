import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Effect, FileSystem, Path, Record as Rec } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { Settings } from "#/settings.ts";

import { unlinkedTools } from "./linked-check.ts";

/** @hime5 vpa-dependencies.test.linked-check.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs
      .makeTempDirectoryScoped({ prefix: "vpa-dependencies-" })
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

/** @hime5 vpa-dependencies.test.linked-check.platform */
const PLATFORM = `${process.platform}-${process.arch}`;

/** @hime5 vpa-dependencies.test.linked-check.settings */
const SETTINGS: Settings = {
  "owner/demo": { version: "1.2.3", assets: { [PLATFORM]: "demo-{version}.tar.gz" } },
};

const unlinkedIn = Effect.fn(function* unlinkedIn(
  files: Readonly<Record<string, string>>,
  settings: Settings,
) {
  const root = yield* directoryWith(files);
  return yield* unlinkedTools(root, settings);
});

/** @hime5 vpa-dependencies.test.linked-check.flags-missing-link */
const flagsMissingLink = Effect.gen(function* flagsMissingLink() {
  const unlinked = yield* unlinkedIn({}, SETTINGS);
  deepStrictEqual(unlinked, ["demo"]);
});

/** @hime5 vpa-dependencies.test.linked-check.passes-linked-tool */
const passesLinkedTool = Effect.gen(function* passesLinkedTool() {
  const unlinked = yield* unlinkedIn({ "node_modules/.bin/demo": "#!/bin/sh\n" }, SETTINGS);
  deepStrictEqual(unlinked, []);
});

/** @hime5 vpa-dependencies.test.linked-check.skips-without-tools */
const skipsWithoutTools = Effect.gen(function* skipsWithoutTools() {
  const unlinked = yield* unlinkedIn({}, {});
  deepStrictEqual(unlinked, []);
});

layer(fixtureLayer)("unlinkedTools", (it) => {
  it.effect("names a tool whose binary is missing from node_modules/.bin", () => flagsMissingLink);

  it.effect("names nothing when every tool binary is linked", () => passesLinkedTool);

  it.effect("names nothing when there are no tools", () => skipsWithoutTools);
});
