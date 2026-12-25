import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { installIn } from "@r_masseater/vpa";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { Layer, Scope } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { dependencies } from "./index.ts";

/** @hime5 vpa-dependencies.test.install.fixture-services */
type FixtureServices = Layer.Success<typeof fixtureLayer> | Scope.Scope;

/** @hime5 vpa-dependencies.test.install.platform */
const PLATFORM = `${process.platform}-${process.arch}`;

/** @hime5 vpa-dependencies.test.install.not-found */
const NOT_FOUND = 404;

/** @hime5 vpa-dependencies.test.install.config */
const CONFIG = `export default {
  dependencies: {
    "owner/first": { version: "1.0.0", assets: { "${PLATFORM}": "first.tar.gz" } },
    "owner/second": { version: "2.0.0", assets: { "${PLATFORM}": "second.tar.gz" } },
  },
};
`;

/** @hime5 vpa-dependencies.test.install.known */
const KNOWN = ["linux-packages.txt are not installed", "owner/first@1.0.0", "owner/second@2.0.0"];

const write = (
  root: string,
  files: Readonly<Record<string, string>>,
): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* writeAll() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1, discard: true },
    ).pipe(Effect.orDie);
  });

/** @hime5 vpa-dependencies.test.install.nothing-found */
const nothingFound = HttpClient.make((request) =>
  Effect.succeed(HttpClientResponse.fromWeb(request, new Response("", { status: NOT_FOUND }))),
);

const refusing = (
  real: ChildProcessSpawner.ChildProcessSpawner["Service"],
): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make((command) => {
    if (!ChildProcess.isStandardCommand(command)) {
      return real.spawn(command);
    }
    return real.spawn(ChildProcess.make("sh", ["-c", "exit 1"], command.options));
  });

const failureOf = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<readonly string[], never, FixtureServices> =>
  Effect.gen(function* fails() {
    const fs = yield* FileSystem.FileSystem;
    const real = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* Effect.orDie(fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" }));
    const variables = { XDG_CACHE_HOME: root, LOCALAPPDATA: root };
    yield* write(root, files);
    const message = yield* installIn(root).pipe(
      Effect.provideService(HttpClient.HttpClient, nothingFound),
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, refusing(real)),
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(variables)),
      Effect.match({ onFailure: (error) => error.message, onSuccess: () => "" }),
    );
    return pipe(
      KNOWN,
      Arr.filter((phrase) => Str.includes(phrase)(message)),
    );
  });

/** @hime5 vpa-dependencies.test.install.names-every-tool */
const namesEveryTool = Effect.gen(function* namesEveryTool() {
  strictEqual(dependencies().key, "dependencies");
  const named = yield* failureOf({ "vite.config.ts": CONFIG });
  deepStrictEqual(named, ["owner/first@1.0.0", "owner/second@2.0.0"]);
});

/** @hime5 vpa-dependencies.test.install.goes-on-without-apt */
const goesOnWithoutApt = Effect.gen(function* goesOnWithoutApt() {
  const named = yield* failureOf({
    "vite.config.ts": CONFIG,
    ".github/linux-packages.txt": "demo\n",
  });
  deepStrictEqual(named, KNOWN);
});

layer(fixtureLayer)("vpa install", (it) => {
  it.effect("names every tool that it could not install", () => namesEveryTool);

  it.effect.runIf(process.platform === "linux")(
    "goes on to the tools when the apt packages cannot be installed",
    () => goesOnWithoutApt,
  );
});
