import { selects } from "@r_masseater/quinvaro/glob";
import { checksFailed, isFileEntry } from "@r_masseater/vpa";
import { Array as Arr, Option, pipe } from "effect";

import type { Reader, TreeFile } from "./reader.ts";

/** @hime5 vpa-lintframe.tree.other-files.reading */
type Reading = (paths: readonly string[]) => readonly TreeFile[];

/** @hime5 vpa-lintframe.tree.other-files.other-files */
export type OtherFiles = (
  readers: readonly Reader[],
) => (globs: readonly string[]) => readonly TreeFile[];

/** @internal */
export const undeclaredRead = (id: string): Error =>
  checksFailed(`${id} はほかのファイルを読む。meta に readsOtherFiles: true を書く`, [
    "書かないと、ほかのファイルが変わっても前の指摘が残る",
  ]);

const remembering = (reader: Reader): Reading => {
  const known = new Map<string, Option.Option<TreeFile>>();
  return (paths) => {
    const unread = pipe(
      paths,
      Arr.filter((path) => !known.has(path)),
    );
    for (const path of unread) {
      known.set(path, Option.none());
    }
    for (const file of reader.read(unread)) {
      known.set(file.path, Option.some(file));
    }
    return pipe(
      paths,
      Arr.map((path) => known.get(path) ?? Option.none()),
      Arr.getSomes,
    );
  };
};

/** @hime5 vpa-lintframe.tree.other-files.entry */
type Entry = Parameters<typeof isFileEntry>[0] & { readonly path: string };

/** @internal */
export const filePathsIn = (entries: readonly Entry[]): readonly string[] =>
  pipe(
    entries,
    Arr.filter(isFileEntry),
    Arr.map(({ path }) => path),
  );

/** @internal */
export const filesAmong = (listed: readonly string[]): OtherFiles => {
  const byLanguage = new Map<string, Reading>();
  const readingBy = (reader: Reader): Reading =>
    byLanguage.getOrInsertComputed(reader.key, () => remembering(reader));
  return (readers) => (globs) => {
    const paths = pipe(listed, Arr.filter(selects(globs)));
    return pipe(
      readers,
      Arr.flatMap((reader) => readingBy(reader)(paths)),
    );
  };
};
