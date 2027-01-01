import { selects } from "@r_masseater/quinvaro/glob";
import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Option, pipe } from "effect";

import type { TreeFile } from "#/read-trees/index.ts";

/** @hime5 vpa-treelint.other-files.undeclared */
const UNDECLARED =
  "Set readsOtherFiles: true in the meta of a rule that reads other files, or treelint keeps its old findings when those files change";

/** @hime5 vpa-treelint.other-files.sources */
export interface OtherFiles {
  readonly listed: readonly string[];
  readonly read: (paths: readonly string[]) => readonly TreeFile[];
}

export const undeclaredRead = (rule: string): Error => checksFailed(`${rule}: ${UNDECLARED}`, []);

export const filesAmong = ({
  listed,
  read,
}: OtherFiles): ((globs: readonly string[]) => readonly TreeFile[]) => {
  const known = new Map<string, TreeFile>();
  return (globs) => {
    const paths = pipe(listed, Arr.filter(selects(globs)));
    const unread = pipe(
      paths,
      Arr.filter((path) => !known.has(path)),
    );
    for (const file of read(unread)) {
      known.set(file.path, file);
    }
    return pipe(
      paths,
      Arr.flatMap((path) => Option.toArray(Option.fromNullishOr(known.get(path)))),
    );
  };
};
