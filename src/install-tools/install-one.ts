import { Effect, FileSystem, Option, Path, Record as Rec, String as Str } from "effect";
import type { PlatformError } from "effect";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import type { VpToolsError } from "#/errors.ts";

import { downloadAsset } from "./download.ts";
import { unpackArchive } from "./extract.ts";
import type { Lock } from "./lock.ts";
import type { Planned } from "./plan.ts";
import type { Resolved } from "./resolve-asset.ts";

/**
 * Services an install needs: files, paths, HTTP downloads and child processes to unpack archives.
 * @internal
 */
export type InstallServices =
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * Ways installing one tool can fail.
 * @internal
 */
export type InstallError = VpToolsError | PlatformError.PlatformError;

/**
 * A tool unpacked into the cache, with the checksums to record in the lock.
 * @internal
 */
export interface Installed {
  readonly planned: Planned;
  readonly directory: string;
  readonly recorded: Lock;
}

/**
 * Characters of the archive checksum kept in a cache folder name.
 * @hime5 vite-plus-adopt.install-one.short-hash
 */
const SHORT_HASH = 12;

/**
 * Index the checksum is shortened from.
 * @hime5 vite-plus-adopt.install-one.start
 */
const START = 0;

/**
 * Slash that splits a scoped tool name into nested cache folders.
 * @hime5 vite-plus-adopt.install-one.separator
 */
const SEPARATOR = "/";

/**
 * Cache folder of a tool version, named by version, platform and checksum so different archives
 * never share one.
 */
const directoryFor = (
  cache: string,
  { name, version, platform }: Planned,
  sha256: string,
): Effect.Effect<string, never, Path.Path> =>
  Effect.gen(function* directory() {
    const path = yield* Path.Path;
    return path.join(
      cache,
      ...Str.split(SEPARATOR)(name),
      `${version}-${platform}-${Str.slice(START, SHORT_HASH)(sha256)}`,
    );
  });

/**
 * Finds the cache folder of a locked tool when it was already unpacked, so it need not be
 * downloaded again.
 */
const alreadyInstalled = (
  cache: string,
  planned: Planned,
  locked: Option.Option<string>,
): Effect.Effect<Option.Option<string>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* lookup() {
    const fs = yield* FileSystem.FileSystem;
    if (Option.isNone(locked)) {
      return Option.none();
    }
    const directory = yield* directoryFor(cache, planned, locked.value);
    const present = yield* fs.exists(directory).pipe(Effect.orElseSucceed(() => false));
    return Option.liftPredicate(directory, () => present);
  });

/**
 * Downloads, verifies and unpacks one planned tool into the cache unless the locked archive is
 * already there.
 * @internal
 */
export const installOne = (
  cache: string,
  lock: Lock,
  { planned, url, listed }: Resolved,
): Effect.Effect<Installed, InstallError, InstallServices> =>
  Effect.gen(function* install() {
    const known = { ...lock, ...listed };
    const locked = Rec.get(known, url);
    const cached = yield* alreadyInstalled(cache, planned, locked);
    if (Option.isSome(cached)) {
      return { planned, directory: cached.value, recorded: listed };
    }
    const { bytes, sha256 } = yield* downloadAsset(locked)(planned, url);
    const directory = yield* directoryFor(cache, planned, sha256);
    yield* unpackArchive(directory)(bytes);
    return { planned, directory, recorded: { ...listed, [url]: sha256 } };
  });
