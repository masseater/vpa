import { Effect, Exit, FileSystem, Function as Fn, Path } from "effect";
import type { PlatformError } from "effect";

/**
 * Moves a staged directory into place, or discards it when another process already placed the
 * target.
 */
const renameOrKeep = (
  staging: string,
  target: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* renameOrKeepPlaced() {
    const fs = yield* FileSystem.FileSystem;
    const renamed = yield* Effect.exit(fs.rename(staging, target));
    if (Exit.isSuccess(renamed) || !(yield* fs.exists(target))) {
      return yield* renamed;
    }
    return yield* fs.remove(staging, { recursive: true });
  });

/**
 * Argument count that tells the data-first call apart from the curried one.
 * @hime5 vite-plus-adopt.place.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Writes a directory into a staging directory next to its target and renames it into place, so
 * readers never see a half-written one.
 * @internal
 */
export const placeAtomically: {
  <Failure, Requirements>(
    write: (staging: string) => Effect.Effect<void, Failure, Requirements>,
  ): (
    target: string,
  ) => Effect.Effect<
    void,
    Failure | PlatformError.PlatformError,
    FileSystem.FileSystem | Path.Path | Requirements
  >;
  <Failure, Requirements>(
    target: string,
    write: (staging: string) => Effect.Effect<void, Failure, Requirements>,
  ): Effect.Effect<
    void,
    Failure | PlatformError.PlatformError,
    FileSystem.FileSystem | Path.Path | Requirements
  >;
} = Fn.dual(
  DATA_FIRST_ARITY,
  <Failure, Requirements>(
    target: string,
    write: (staging: string) => Effect.Effect<void, Failure, Requirements>,
  ): Effect.Effect<
    void,
    Failure | PlatformError.PlatformError,
    FileSystem.FileSystem | Path.Path | Requirements
  > =>
    Effect.gen(function* place() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* fs.makeDirectory(path.dirname(target), { recursive: true });
      const staging = yield* fs.makeTempDirectory({
        directory: path.dirname(target),
        prefix: ".partial-",
      });
      yield* write(staging);
      yield* renameOrKeep(staging, target);
    }),
);
