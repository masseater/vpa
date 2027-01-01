import { isInside, toPosix } from "@r_masseater/quinvaro";
import { placeLink } from "@r_masseater/vpa/download";
import { Array as Arr, Effect, FileSystem, Option, Path, pipe } from "effect";
import type { PlatformError } from "effect";

import { OS } from "#/operating-system.ts";

import { binDirectory, entryNameOf, launcherOf, targetOf } from "./bin-entry.ts";
import type { ExtractError, ExtractServices } from "./extract.ts";
import type { Executable } from "./find-executable.ts";
import { replaceFile } from "./replace-file.ts";

/** @hime5 vpa-dependencies.link-bin.concurrency */
const CONCURRENCY = 8;

const linkIn =
  (bin: string) =>
  ({ name, target }: Executable): Effect.Effect<void, ExtractError, ExtractServices> =>
    Effect.gen(function* link() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const entry = path.join(bin, entryNameOf(name));
      if (process.platform !== OS.win32) {
        return yield* placeLink(target, entry);
      }
      yield* fs.makeDirectory(bin, { recursive: true });
      return yield* replaceFile(entry, launcherOf(target));
    });

/** @internal */
export const linkExecutables =
  (root: string) =>
  (executables: readonly Executable[]): Effect.Effect<void, ExtractError, ExtractServices> =>
    Effect.gen(function* linkAll() {
      const bin = yield* binDirectory(root);
      const unlinked = pipe(
        executables,
        Arr.filter(({ isLinked }) => !isLinked),
      );
      yield* Effect.forEach(unlinked, linkIn(bin), { concurrency: 1, discard: true });
    });

/** @internal */
export const unlinkOthers = (
  root: string,
  cache: string,
  wanted: readonly string[],
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* unlink() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const bin = yield* binDirectory(root);
    const entries = yield* fs.readDirectory(bin).pipe(Effect.orElseSucceed(() => []));
    const isCached = isInside(toPosix(cache));
    const leadsToCache = (entry: string): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
      targetOf(entry).pipe(Effect.map(Option.map(toPosix)), Effect.map(Option.exists(isCached)));
    const kept = pipe(wanted, Arr.map(entryNameOf));
    const others = pipe(
      entries,
      Arr.difference(kept),
      Arr.map((entry) => path.join(bin, entry)),
    );
    const cached = yield* Effect.filter(others, leadsToCache, { concurrency: CONCURRENCY });
    yield* Effect.forEach(cached, (entry) => fs.remove(entry, { force: true }), {
      concurrency: 1,
      discard: true,
    });
  });
