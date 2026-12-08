import { captured } from "@r_masseater/node-repo/process";
import { Config, Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";
import { placeAtomically } from "#/place.ts";

/**
 * Services that unpacking a downloaded tool archive needs: the file system, paths and process
 * spawning.
 * @internal
 */
export type ExtractServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * Failures that unpacking a tool archive can end with.
 * @internal
 */
export type ExtractError = VpToolsError | PlatformError.PlatformError;

/**
 * Extension appended to the staging directory's name for the archive file written next to it before
 * unpacking.
 * @hime5 vite-plus-adopt.extract.archive-suffix
 */
const ARCHIVE_SUFFIX = ".archive";

/**
 * Windows directory assumed when the SystemRoot variable is unset, used to find the bundled tar.
 * @hime5 vite-plus-adopt.extract.default-system-root
 */
const DEFAULT_SYSTEM_ROOT = String.raw`C:\Windows`;

/**
 * Command that unpacks archives, the tar shipped with Windows on that platform and tar from the
 * path elsewhere.
 * @hime5 vite-plus-adopt.extract.tar-file
 */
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

/** Runs tar to unpack an archive into a directory and fails with its output when it exits badly. */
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

/**
 * Unpacks downloaded archive bytes into a tool's directory atomically, so a failed unpack leaves
 * nothing half written.
 * @internal
 */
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
