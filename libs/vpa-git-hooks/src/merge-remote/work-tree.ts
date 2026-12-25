import { Effect, FileSystem, Option, Path } from "effect";
import type { PlatformError } from "effect";

/** @hime5 vpa-git-hooks.work-tree.repository */
const REPOSITORY = ".git";

/** @hime5 vpa-git-hooks.work-tree.services */
type Services = FileSystem.FileSystem | Path.Path;

const topAbove = (
  directory: string,
): Effect.Effect<Option.Option<string>, PlatformError.PlatformError, Services> =>
  Effect.gen(function* look() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const isTop = yield* fs.exists(path.join(directory, REPOSITORY));
    if (isTop) {
      return Option.some(directory);
    }
    const above = path.dirname(directory);
    if (above === directory) {
      return Option.none();
    }
    return yield* topAbove(above);
  });

/** @internal */
export const workTreeOf = (
  root: string,
): Effect.Effect<string, PlatformError.PlatformError, Services> =>
  topAbove(root).pipe(Effect.map(Option.getOrElse(() => root)));
