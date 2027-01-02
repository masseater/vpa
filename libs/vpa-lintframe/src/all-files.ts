import { filesAmong, listGitEntries } from "@r_masseater/vpa";
import { Effect } from "effect";

/**
 * @hime5 vpa-lintframe.all-files.all-files
 * @internal
 */
export interface AllFiles {
  readonly listing: ReturnType<typeof listGitEntries>;
  readonly files: ReturnType<typeof filesAmong>;
}

/** @internal */
export const allFilesIn = Effect.fn(function* allFilesIn(root: string): Effect.fn.Return<AllFiles> {
  const listing = yield* Effect.cached(listGitEntries(root, []));
  const files = yield* listing.pipe(
    Effect.flatMap((entries) => filesAmong(root, entries)),
    Effect.cached,
  );
  return { listing, files };
});
