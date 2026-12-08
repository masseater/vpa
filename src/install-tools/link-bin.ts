import { Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";

/**
 * Path segments, under the project root, of the folder where package managers put command shims.
 * @hime5 vite-plus-adopt.link-bin.bin-directory
 */
const BIN_DIRECTORY = ["node_modules", ".bin"];

/** Windows .cmd script body that forwards every argument to the installed program. */
const launcher = (target: string): string => `@"${target}" %*\r\n`;

/**
 * A command to expose in node_modules/.bin and the file it should run.
 * @internal
 */
export interface Executable {
  readonly name: string;
  readonly target: string;
}

/**
 * Exposes an installed program as a command, with a symlink on POSIX or a .cmd launcher on Windows.
 * @internal
 */
export const linkExecutable =
  (root: string) =>
  ({
    name,
    target,
  }: Executable): Effect.Effect<
    void,
    PlatformError.PlatformError,
    FileSystem.FileSystem | Path.Path
  > =>
    Effect.gen(function* linkOne() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = path.join(root, ...BIN_DIRECTORY);
      yield* fs.makeDirectory(directory, { recursive: true });
      if (process.platform === "win32") {
        return yield* fs.writeFileString(path.join(directory, `${name}.cmd`), launcher(target));
      }
      const entry = path.join(directory, name);
      yield* fs.remove(entry, { force: true });
      return yield* fs.symlink(target, entry);
    });
