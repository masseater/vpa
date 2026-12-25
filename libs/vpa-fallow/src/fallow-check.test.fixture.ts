import { fileURLToPath } from "node:url";

import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, FileSystem, Order, Path, Record as Rec, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { fallowCheck } from "./fallow-check.ts";

type Outcome = Effect.Success<ReturnType<typeof fallowCheck>>;

type Failure = Effect.Error<ReturnType<typeof fallowCheck>>;

type Settings = Parameters<typeof fallowCheck>[0]["settings"];

/**
 * @hime5 vpa-fallow.test.fallow-check.fixture-services
 * @internal
 */
export type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/**
 * @hime5 vpa-fallow.test.fallow-check.files
 * @internal
 */
export type Files = Readonly<Record<string, string>>;

/**
 * @hime5 vpa-fallow.test.fallow-check.launcher
 * @internal
 */
export const LAUNCHER = "node_modules/fallow/bin/fallow";

/** @hime5 vpa-fallow.test.fallow-check.real-fallow */
const REAL_FALLOW: Files = {
  [LAUNCHER]: `require(${toJson(fileURLToPath(new URL(`../${LAUNCHER}`, import.meta.url)))});\n`,
  ".gitignore": "node_modules\n.fallow\n",
};

/**
 * @hime5 vpa-fallow.test.fallow-check.clean-project
 * @internal
 */
export const CLEAN_PROJECT: Files = {
  ...REAL_FALLOW,
  "package.json": toJson({ name: "fixture", type: "module", main: "src/index.ts" }),
  "src/index.ts": "export const used = 1;\n",
};

/** @internal */
export const directoryWith = (files: Files): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-fallow-test-" });
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    );
    yield* spawner.exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    yield* spawner.exitCode(ChildProcess.make("git", ["add", "-A"], { cwd: root }));
    return root;
  }).pipe(Effect.orDie);

/** @internal */
export const checked = (
  root: string,
  settings: Settings = {},
  given: readonly string[] = [],
): Effect.Effect<Outcome, Failure, FixtureServices> =>
  fallowCheck({ key: "fallow", root, configFiles: [], settings, arguments: given });

/** @internal */
export const placesOf = ({ findings }: Outcome): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ rule, file }) => `${rule} ${file}`),
    Arr.sortWith((text) => text, Order.String),
  );
