import { segments, toPosix } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import type { VpaError } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Option, Order, Path, pipe } from "effect";
import type { PlatformError } from "effect";

/** @hime5 vpa-dependencies.find-executable.windows-extension */
const WINDOWS_EXTENSION = ".exe";

const fileNameOf = (name: string): string => {
  if (process.platform === "win32") {
    return `${name}${WINDOWS_EXTENSION}`;
  }
  return name;
};

const depthOf = (entry: string): number => Arr.length(segments(toPosix(entry)));

const byDepth = Order.mapInput(Order.Number, depthOf);

/** @internal */
export const findExecutable =
  (directory: string) =>
  (
    name: string,
  ): Effect.Effect<
    string,
    VpaError | PlatformError.PlatformError,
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
