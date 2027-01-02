import { Effect, FileSystem, Path } from "effect";
import type { PlatformError } from "effect";

/** @hime5 vpa.replace-file.draft-prefix */
const DRAFT_PREFIX = ".draft-";

const takePlace = Effect.fn(function* takePlace(
  draft: string,
  file: string,
): Effect.fn.Return<void, PlatformError.PlatformError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const former = `${draft}-former`;
  const take = fs.rename(draft, file);
  const makeWayAndTake = Effect.gen(function* makeWay() {
    yield* fs.rename(file, former).pipe(Effect.ignore({ log: "Debug" }));
    yield* take.pipe(
      Effect.tapError(() => fs.rename(former, file).pipe(Effect.ignore({ log: "Warn" }))),
    );
    yield* fs.remove(former, { force: true }).pipe(Effect.ignore({ log: "Debug" }));
  });
  yield* take.pipe(Effect.catchReason("PlatformError", "PermissionDenied", () => makeWayAndTake));
});

/** @stability experimental */
export const replaceFile = Effect.fn(function* replaceFile(file: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const draft = yield* fs.makeTempFileScoped({
    directory: path.dirname(file),
    prefix: DRAFT_PREFIX,
  });
  yield* fs.writeFileString(draft, text);
  yield* takePlace(draft, file);
}, Effect.scoped);
