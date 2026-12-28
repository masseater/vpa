import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Path,
  Ref,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { buildPackage } from "./blood.ts";

/** @hime5 vpa-lintframe.test.blood.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-lintframe.test.blood.files */
type Files = readonly string[];

/** @hime5 vpa-lintframe.test.blood.build */
const BUILD = "build --emit cdylib --release -o words.node";

const packageWith = (files: Files): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* layout() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-lintframe-" });
    const directory = path.join(root, "outer", "inner");
    yield* fs.makeDirectory(directory, { recursive: true });
    yield* Effect.forEach(files, (file) => fs.writeFileString(path.join(root, file), ""), {
      concurrency: 1,
      discard: true,
    });
    return directory;
  }).pipe(Effect.orDie);

const spawnerNoting = (
  real: ChildProcessSpawner.ChildProcessSpawner["Service"],
  ran: Ref.Ref<readonly string[]>,
): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make((command) =>
    Effect.gen(function* spawn() {
      if (ChildProcess.isStandardCommand(command)) {
        const args = pipe(command.args, Arr.map(String), Arr.join(" "));
        yield* Ref.update(ran, Arr.append(Str.replace("/d /c blood ", "")(args)));
      }
      return yield* real.spawn(ChildProcess.make(process.execPath, ["--version"]));
    }),
  );

const commandsFor = (files: Files): Effect.Effect<readonly string[], never, FixtureServices> =>
  Effect.gen(function* commandsRun() {
    const directory = yield* packageWith(files);
    const real = yield* ChildProcessSpawner.ChildProcessSpawner;
    const ran = yield* Ref.make<readonly string[]>([]);
    yield* buildPackage({ directory, output: "words.node" }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawnerNoting(real, ran)),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromUnknown({ XDG_CACHE_HOME: directory }),
      ),
    );
    return yield* Ref.get(ran);
  }).pipe(Effect.orDie);

layer(fixtureLayer, { excludeTestServices: true })("building a Blood package", (it) => {
  it.effect.each([
    ["outer/inner/package.lock"],
    ["outer/package.lock", "outer/workspace.blood"],
  ] satisfies readonly Files[])("fetches the locked packages before the build", (files) =>
    Effect.gen(function* fetches() {
      const commands = yield* commandsFor(files);
      deepStrictEqual(commands, ["pkg fetch", BUILD]);
    }),
  );

  it.effect.each([
    ["outer/inner/package.blood"],
    ["package.lock", "outer/workspace.blood"],
  ] satisfies readonly Files[])("only builds a package whose workspace has no lock", (files) =>
    Effect.gen(function* builds() {
      const commands = yield* commandsFor(files);
      deepStrictEqual(commands, [BUILD]);
    }),
  );
});
