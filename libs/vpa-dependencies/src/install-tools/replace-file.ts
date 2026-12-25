import { Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";

/** @internal */
export const replaceFile = (
  file: string,
  text: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* replace() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const name = path.basename(file);
    const staging = yield* fs.makeTempDirectoryScoped({
      directory: path.dirname(file),
      prefix: `.${name}-`,
    });
    const staged = path.join(staging, name);
    yield* fs.writeFileString(staged, text);
    yield* fs.rename(staged, file);
  }).pipe(Effect.scoped);
