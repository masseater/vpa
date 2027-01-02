import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { toolFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Path, pipe } from "effect";
import type { FileSystem } from "effect";

import { exposes, openAddon, prebuiltOf } from "#/addon/index.ts";

/** @hime5 vpa-lintframe.shared.store */
const STORE = [NODE_MODULES_DIRECTORY, ".cache", "vpa-lintframe", "digests-1"];

/** @hime5 vpa-lintframe.shared.addon */
interface DigestAddon {
  readonly digestFiles: (
    root: string,
    store: string,
    paths: readonly string[],
  ) => readonly (string | null)[];
}

const open = openAddon<DigestAddon>({
  isAddon: exposes<DigestAddon>(["digestFiles"]),
  madeBy: "digests!",
});

/** @internal */
export const sharedDigests: (
  root: string,
  paths: readonly string[],
) => Effect.Effect<ReadonlyMap<string, string>, never, FileSystem.FileSystem | Path.Path> =
  Effect.fn(
    function* sharedDigests(root: string, paths: readonly string[]) {
      const path = yield* Path.Path;
      const { digestFiles } = yield* prebuiltOf(import.meta.filename).pipe(Effect.flatMap(open));
      const digests = yield* Effect.try({
        try: () => digestFiles(root, path.join(root, ...STORE), paths),
        catch: toolFailed(root),
      });
      return new Map(
        pipe(
          Arr.zip(paths, digests),
          Arr.map(([file, digest]) =>
            pipe(
              Option.fromNullishOr(digest),
              Option.map((found) => [file, found] as const),
            ),
          ),
          Arr.getSomes,
        ),
      );
    },
    (effect, _root: string, paths: readonly string[]) =>
      effect.pipe(
        Effect.tapError((failure) => Effect.logDebug(failure)),
        Effect.orElseSucceed(() => new Map<string, string>()),
        Effect.withSpan("vpa-lintframe.share_digests", {
          attributes: { "vpa-lintframe.files": paths.length },
        }),
      ),
  );
