import type { checksFailed } from "@r_masseater/vpa";
import { Effect, FileSystem, Option, Path, Record as Rec, String as Str } from "effect";
import type { PlatformError } from "effect";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import { downloadAsset } from "./download.ts";
import { unpackArchive } from "./extract.ts";
import type { Lock } from "./lock.ts";
import type { Planned } from "./plan.ts";
import type { Resolved } from "./resolve-asset.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-dependencies.install-one.install-services
 * @internal
 */
export type InstallServices =
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * @hime5 vpa-dependencies.install-one.install-error
 * @internal
 */
export type InstallError = VpaError | PlatformError.PlatformError;

/**
 * @hime5 vpa-dependencies.install-one.installed
 * @internal
 */
export interface Installed {
  readonly planned: Planned;
  readonly directory: string;
  readonly recorded: Lock;
}

/** @hime5 vpa-dependencies.install-one.short-hash */
const SHORT_HASH = 12;

/** @hime5 vpa-dependencies.install-one.start */
const START = 0;

/** @hime5 vpa-dependencies.install-one.separator */
const SEPARATOR = "/";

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

/** @internal */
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
