import { Array as Arr, Effect, FileSystem, Option, Order, Path, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";

import { checksFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

/**
 * Suffix executables have on Windows.
 * @hime5 vite-plus-adopt.find-executable.windows-extension
 */
const WINDOWS_EXTENSION = ".exe";

/**
 * Matches either path separator, so depth counts work on every platform.
 * @hime5 vite-plus-adopt.find-executable.separators
 */
const SEPARATORS = /[\\/]/u;

/** File name an executable has on the current platform. */
const fileNameOf = (name: string): string => {
  if (process.platform === "win32") {
    return `${name}${WINDOWS_EXTENSION}`;
  }
  return name;
};

/** Counts the folders an archive entry is nested in. */
const depthOf = (entry: string): number => Arr.length(Str.split(SEPARATORS)(entry));

/** Orders archive entries from the shallowest, so the top-most matching executable wins. */
const byDepth = Order.mapInput(Order.Number, depthOf);

/**
 * Finds an executable inside an unpacked archive, preferring the least nested copy.
 * @internal
 */
export const findExecutable =
  (directory: string) =>
  (
    name: string,
  ): Effect.Effect<
    string,
    VpToolsError | PlatformError.PlatformError,
    FileSystem.FileSystem | Path.Path
  > =>
    Effect.gen(function* find() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const entries = yield* fs.readDirectory(directory, { recursive: true });
      const wanted = fileNameOf(name);
      return yield* pipe(
        entries,
        Arr.filter((entry) => path.basename(entry) === wanted),
        Arr.sortBy(byDepth),
        Arr.head,
        Option.map((entry) => path.join(directory, entry)),
        Effect.fromOption,
        Effect.mapError(() =>
          checksFailed(`${wanted} is not in the archive unpacked at ${directory}`),
        ),
      );
    });
