import { Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";

/** @hime5 vpa.replace-file.draft-prefix */
const DRAFT_PREFIX = ".draft-";

const takePlace = (
  draft: string,
  file: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* rename() {
    const fs = yield* FileSystem.FileSystem;
    const former = `${draft}-former`;
    const take = fs.rename(draft, file);
    const makeWayAndTake = Effect.gen(function* makeWay() {
      yield* Effect.ignore(fs.rename(file, former));
      yield* take.pipe(Effect.tapError(() => Effect.ignore(fs.rename(former, file))));
      yield* Effect.ignore(fs.remove(former, { force: true }));
    });
    yield* take.pipe(Effect.catchReason("PlatformError", "PermissionDenied", () => makeWayAndTake));
  });

/** @stability experimental */
export const replaceFile = (
  file: string,
  text: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* replace() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const draft = yield* fs.makeTempFileScoped({
      directory: path.dirname(file),
      prefix: DRAFT_PREFIX,
    });
    yield* fs.writeFileString(draft, text);
    yield* takePlace(draft, file);
  }).pipe(Effect.scoped);
