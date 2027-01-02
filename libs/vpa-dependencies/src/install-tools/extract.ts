import { run } from "@r_masseater/node-repo/process";
import { Config, Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { OS } from "#/operating-system.ts";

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
export type ExtractError = Effect.Error<ReturnType<typeof run>> | PlatformError.PlatformError;

/** @hime5 vpa-dependencies.extract.default-system-root */
const DEFAULT_SYSTEM_ROOT = String.raw`C:\Windows`;

/** @hime5 vpa-dependencies.extract.owned-by-this-user */
const OWNED_BY_THIS_USER = ["--no-same-owner", "--no-same-permissions"];

/** @hime5 vpa-dependencies.extract.tar-file */
const tarFile: Effect.Effect<string, never, Path.Path> = Effect.gen(function* tarFile() {
  if (process.platform !== OS.win32) {
    return "tar";
  }
  const path = yield* Path.Path;
  const systemRoot = yield* Config.NonEmptyString("SystemRoot").pipe(
    Effect.orElseSucceed(() => DEFAULT_SYSTEM_ROOT),
  );
  return path.join(systemRoot, "System32", "tar.exe");
});

/** @internal */
export const unpackArchive = (
  into: string,
): ((bytes: Uint8Array) => Effect.Effect<void, ExtractError, ExtractServices>) =>
  Effect.fn(function* unpack(bytes: Uint8Array) {
    const fs = yield* FileSystem.FileSystem;
    const tar = yield* tarFile;
    const archive = yield* fs.makeTempFileScoped({ directory: into });
    yield* fs.writeFile(archive, bytes);
    yield* run(tar, ["-xf", archive, "-C", into, ...OWNED_BY_THIS_USER]);
  }, Effect.scoped);
