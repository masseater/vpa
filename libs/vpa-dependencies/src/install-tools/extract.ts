import { captured } from "@r_masseater/node-repo/process";
import { toolFailed } from "@r_masseater/vpa";
import type { checksFailed } from "@r_masseater/vpa";
import { placeAtomically } from "@r_masseater/vpa/download";
import { Config, Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-dependencies.extract.extract-services
 * @internal
 */
export type ExtractServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * @hime5 vpa-dependencies.extract.extract-error-type
 * @internal
 */
export type ExtractError = VpaError | PlatformError.PlatformError;

/** @hime5 vpa-dependencies.extract.archive-suffix */
const ARCHIVE_SUFFIX = ".archive";

/** @hime5 vpa-dependencies.extract.default-system-root */
const DEFAULT_SYSTEM_ROOT = String.raw`C:\Windows`;

/** @hime5 vpa-dependencies.extract.tar-file */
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
