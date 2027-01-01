import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Effect, FileSystem, Path, String as Str } from "effect";
import type { Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { Settings } from "#/settings.ts";

import { entryNameOf } from "./bin-entry.ts";
import { linkExecutables } from "./link-bin.ts";
import { unlinkedTools } from "./linked-check.ts";

/** @hime5 vpa-dependencies.test.linked-check.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-dependencies.test.linked-check.platform */
const PLATFORM = `${process.platform}-${process.arch}`;

/** @hime5 vpa-dependencies.test.linked-check.settings */
const SETTINGS: Settings = {
  "owner/demo": { version: "1.2.3", assets: { [PLATFORM]: "demo-{version}.tar.gz" } },
};

/** @hime5 vpa-dependencies.test.linked-check.sha256-length */
const SHA256_LENGTH = 64;

const sha256Of = (digit: string): string => Str.repeat(SHA256_LENGTH)(digit);

const settingsWith = (sha256: string): Settings => ({
  "owner/demo": { version: "1.2.3", sha256: { [PLATFORM]: sha256 } },
});

/** @hime5 vpa-dependencies.test.linked-check.new-root */
const newRoot: Effect.Effect<string, never, FixtureServices> = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" })),
  Effect.orDie,
);

const targetAt = (root: string, version: string): Effect.Effect<string, never, FixtureServices> =>
  Path.Path.pipe(
    Effect.map((path) =>
      path.join(root, "cache", "owner", "demo", sha256Of("a"), `${version}-${PLATFORM}`, "demo"),
    ),
  );

const link = (root: string, target: string): Effect.Effect<void, never, FixtureServices> =>
  linkExecutables(root)([{ name: "demo", target, isLinked: false }]).pipe(Effect.orDie);

const write = (file: string): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* writeFile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, "#!/bin/sh\n");
  }).pipe(Effect.orDie);

/** @hime5 vpa-dependencies.test.linked-check.flags-missing-link */
const flagsMissingLink = Effect.gen(function* flagsMissingLink() {
  const root = yield* newRoot;
  const unlinked = yield* unlinkedTools(root, SETTINGS);
  deepStrictEqual(unlinked, ["demo"]);
});

/** @hime5 vpa-dependencies.test.linked-check.passes-linked-tool */
const passesLinkedTool = Effect.gen(function* passesLinkedTool() {
  const root = yield* newRoot;
  const target = yield* targetAt(root, "1.2.3");
  yield* write(target);
  yield* link(root, target);
  const unlinked = yield* unlinkedTools(root, SETTINGS);
  deepStrictEqual(unlinked, []);
});

/** @hime5 vpa-dependencies.test.linked-check.flags-another-version */
const flagsAnotherVersion = Effect.gen(function* flagsAnotherVersion() {
  const root = yield* newRoot;
  const target = yield* targetAt(root, "1.2.2");
  yield* write(target);
  yield* link(root, target);
  const unlinked = yield* unlinkedTools(root, SETTINGS);
  deepStrictEqual(unlinked, ["demo"]);
});

/** @hime5 vpa-dependencies.test.linked-check.flags-another-tool */
const flagsAnotherTool = Effect.gen(function* flagsAnotherTool() {
  const root = yield* newRoot;
  const target = yield* targetAt(root, "1.2.3");
  yield* write(target);
  yield* link(root, target);
  const unlinked = yield* unlinkedTools(root, { "fork/demo": { version: "1.2.3" } });
  deepStrictEqual(unlinked, ["demo"]);
});

/** @hime5 vpa-dependencies.test.linked-check.flags-another-archive */
const flagsAnotherArchive = Effect.gen(function* flagsAnotherArchive() {
  const root = yield* newRoot;
  const target = yield* targetAt(root, "1.2.3");
  yield* write(target);
  yield* link(root, target);
  const same = yield* unlinkedTools(root, settingsWith(sha256Of("a")));
  const other = yield* unlinkedTools(root, settingsWith(sha256Of("b")));
  deepStrictEqual({ same, other }, { same: [], other: ["demo"] });
});

/** @hime5 vpa-dependencies.test.linked-check.flags-a-lost-target */
const flagsALostTarget = Effect.gen(function* flagsALostTarget() {
  const root = yield* newRoot;
  const target = yield* targetAt(root, "1.2.3");
  yield* link(root, target);
  const unlinked = yield* unlinkedTools(root, SETTINGS);
  deepStrictEqual(unlinked, ["demo"]);
});

/** @hime5 vpa-dependencies.test.linked-check.flags-another-program */
const flagsAnotherProgram = Effect.gen(function* flagsAnotherProgram() {
  const path = yield* Path.Path;
  const root = yield* newRoot;
  yield* write(path.join(root, "node_modules", ".bin", entryNameOf("demo")));
  const unlinked = yield* unlinkedTools(root, SETTINGS);
  deepStrictEqual(unlinked, ["demo"]);
});

/** @hime5 vpa-dependencies.test.linked-check.skips-without-tools */
const skipsWithoutTools = Effect.gen(function* skipsWithoutTools() {
  const root = yield* newRoot;
  const unlinked = yield* unlinkedTools(root, {});
  deepStrictEqual(unlinked, []);
});

layer(fixtureLayer)("unlinkedTools", (it) => {
  it.effect("names a tool whose binary is missing from node_modules/.bin", () => flagsMissingLink);

  it.effect("names nothing when every tool is linked at its version", () => passesLinkedTool);

  it.effect("names a tool that is linked at another version", () => flagsAnotherVersion);

  it.effect(
    "names a tool that is linked to another archive than its sha256 says",
    () => flagsAnotherArchive,
  );

  it.effect("names a tool that is linked to the archive of another one", () => flagsAnotherTool);

  it.effect("names a tool whose link leads to a file that is gone", () => flagsALostTarget);

  it.effect("names a tool whose name another program has taken", () => flagsAnotherProgram);

  it.effect("names nothing when there are no tools", () => skipsWithoutTools);
});
