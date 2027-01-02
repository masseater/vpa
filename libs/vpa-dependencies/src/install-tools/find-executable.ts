import { isInside, segments, toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, FileSystem, Option, Order, Path, pipe } from "effect";
import type { PlatformError } from "effect";

import { OS } from "#/operating-system.ts";

import { binDirectory, entryNameOf, targetOf } from "./bin-entry.ts";

/**
 * @hime5 vpa-dependencies.find-executable.executable
 * @internal
 */
export interface Executable {
  readonly name: string;
  readonly target: string;
  readonly isLinked: boolean;
}

/** @hime5 vpa-dependencies.find-executable.mode-base */
const MODE_BASE = 8;

/** @hime5 vpa-dependencies.find-executable.runnable-mode */
const RUNNABLE_MODE = /[1357][0-7]{0,2}$/u;

const fileNameOf = (name: string): string => {
  if (process.platform === OS.win32) {
    return `${name}.exe`;
  }
  return name;
};

const isRunnable = (mode: number): boolean =>
  process.platform === OS.win32 || RUNNABLE_MODE.test(mode.toString(MODE_BASE));

const isExecutable = (file: string): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.stat(file)),
    Effect.map(({ type, mode }) => type === "File" && isRunnable(mode)),
    Effect.tapError(Effect.logDebug),
    Effect.orElseSucceed(() => false),
  );

const depthOf = (entry: string): number => Arr.length(segments(toPosix(entry)));

const shallowestFirst = Order.combine(Order.mapInput(Order.Number, depthOf), Order.String);

const linkedInto = Effect.fn(function* linkedInto(
  root: string,
  directory: string,
  name: string,
): Effect.fn.Return<Option.Option<string>, never, FileSystem.FileSystem | Path.Path> {
  const path = yield* Path.Path;
  const bin = yield* binDirectory(root);
  const target = yield* targetOf(path.join(bin, entryNameOf(name)));
  const isInHere = isInside(toPosix(directory));
  return yield* pipe(
    Option.toArray(target),
    Arr.filter((file) => isInHere(toPosix(file))),
    Effect.findFirst(isExecutable),
  );
});

const searchedIn = Effect.fn(function* searchedIn(
  directory: string,
  name: string,
): Effect.fn.Return<
  Option.Option<string>,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fs.readDirectory(directory, { recursive: true });
  return yield* pipe(
    entries,
    Arr.filter((entry) => path.basename(entry) === fileNameOf(name)),
    Arr.sortBy(shallowestFirst),
    Arr.map((entry) => path.join(directory, entry)),
    Effect.findFirst(isExecutable),
  );
});

/** @internal */
export const findExecutable = (
  root: string,
  directory: string,
): ((
  name: string,
) => Effect.Effect<
  Option.Option<Executable>,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path
>) =>
  Effect.fn(function* find(
    name: string,
  ): Effect.fn.Return<
    Option.Option<Executable>,
    PlatformError.PlatformError,
    FileSystem.FileSystem | Path.Path
  > {
    const linked = yield* linkedInto(root, directory, name);
    const found = yield* Option.match(linked, {
      onNone: () => searchedIn(directory, name),
      onSome: Effect.succeedSome,
    });
    return found.pipe(Option.map((target) => ({ name, target, isLinked: Option.isSome(linked) })));
  });
