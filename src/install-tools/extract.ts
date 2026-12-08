import { captured } from "@r_masseater/node-repo/process";
import { Config, Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";
import { placeAtomically } from "#/place.ts";

/** @internal */
export type ExtractServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/** @internal */
export type ExtractError = VpToolsError | PlatformError.PlatformError;

/** @hime5 vite-plus-adopt.extract.archive-suffix Extension appended to the staging directory's name for the archive file written next to it before unpacking. */
const ARCHIVE_SUFFIX = ".archive";

/** @hime5 vite-plus-adopt.extract.default-system-root Windows directory assumed when the SystemRoot variable is unset, used to find the bundled tar. */
const DEFAULT_SYSTEM_ROOT = String.raw`C:\Windows`;

/** @hime5 vite-plus-adopt.extract.tar-file Command that unpacks archives, the tar shipped with Windows on that platform and tar from the path elsewhere. */
const tarFile: Effect.Effect<string, never, Path.Path> = Effect.gen(function* tarFile() {
  if (process.platform !== "win32") {
    return "tar";
  }
  const path = yield* Path.Path;
  const systemRoot = yield* Config.NonEmptyString("SystemRoot").pipe(
    Effect.orElseSucceed(() => DEFAULT_SYSTEM_ROOT),
  );
  return path.join(systemRoot, "System32", "tar.exe");
});

const untar = (
  archive: string,
  directory: string,
): Effect.Effect<void, ExtractError, ExtractServices> =>
  Effect.gen(function* run() {
    const file = yield* tarFile;
    const report = yield* captured({
      cwd: directory,
      command: file,
      args: ["-xf", archive, "-C", directory],
    });
    yield* Effect.filterOrFail(
      Effect.succeed(report),
      ({ valid }) => valid,
      ({ output }) => toolFailed("tar")(output),
    );
  });

/** @internal */
export const unpackArchive =
  (target: string) =>
  (bytes: Uint8Array): Effect.Effect<void, ExtractError, ExtractServices> =>
    placeAtomically(target, (staging) =>
      Effect.gen(function* unpack() {
        const fs = yield* FileSystem.FileSystem;
        const archive = `${staging}${ARCHIVE_SUFFIX}`;
        yield* fs.writeFile(archive, bytes);
        yield* untar(archive, staging);
        yield* fs.remove(archive);
      }),
    );
