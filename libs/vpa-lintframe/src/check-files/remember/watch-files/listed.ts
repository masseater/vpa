import { ancestors, once } from "@r_masseater/quinvaro";
import { isFileEntry } from "@r_masseater/vpa";
import type { listGitEntries } from "@r_masseater/vpa";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Effect } from "effect";

type Entries = Effect.Success<ReturnType<typeof listGitEntries>>;

/**
 * @hime5 vpa-lintframe.listed.listed
 * @internal
 */
export interface Listed {
  readonly kindOf: (path: string) => Option.Option<Entries[number]["kind"]>;
  readonly isFile: (path: string) => boolean;
  readonly below: (folder: string) => Option.Option<string>;
}

const byFolder = (entries: Entries): ReadonlyMap<string, readonly string[]> => {
  const folders = new Map<string, string[]>();
  for (const { path, kind } of entries) {
    for (const folder of ancestors(path)) {
      folders.getOrInsertComputed(folder, () => []).push(`${path} ${kind}`);
    }
  }
  return folders;
};

/** @internal */
export const listedIn = (entries: Entries): Listed => {
  const listed = new Map(
    pipe(
      entries,
      Arr.map((entry) => [entry.path, entry]),
    ),
  );
  const entryAt = (path: string): Option.Option<Entries[number]> =>
    Option.fromUndefinedOr(listed.get(path));
  const folders = once(() => byFolder(entries));
  return {
    kindOf: (path) => Option.map(entryAt(path), ({ kind }) => kind),
    isFile: (path) => Option.exists(entryAt(path), isFileEntry),
    below: (folder) =>
      pipe(
        Option.fromUndefinedOr(folders().get(folder)),
        Option.map(Arr.sortBy(Str.Order)),
        Option.map(Arr.join("\0")),
      ),
  };
};
