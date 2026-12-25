import type { listGitEntries } from "@r_masseater/vpa";
import { Array as Arr, Option, pipe } from "effect";
import type { Effect } from "effect";

type Entries = Effect.Success<ReturnType<typeof listGitEntries>>;

/**
 * @hime5 vpa-lintframe.listed.listed
 * @internal
 */
export interface Listed {
  readonly kindOf: (path: string) => Option.Option<Entries[number]["kind"]>;
}

/** @internal */
export const listedIn = (entries: Entries): Listed => {
  const kinds = new Map(
    pipe(
      entries,
      Arr.map(({ path, kind }) => [path, kind]),
    ),
  );
  return { kindOf: (path) => Option.fromUndefinedOr(kinds.get(path)) };
};
