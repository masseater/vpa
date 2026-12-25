import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Function as Fn,
  Path,
  String as Str,
  pipe,
} from "effect";

import { checksFailed } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import type { ToolServices } from "./tool.ts";

/** @hime5 vpa.git.listing */
type Listing = Effect.Effect<readonly string[], ToolError, ToolServices>;

/** @hime5 vpa.git.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa.git.concurrency */
const CONCURRENCY = 64;

/** @hime5 vpa.git.list-files */
const LIST_FILES = [
  "ls-files",
  "-z",
  "-t",
  "--stage",
  "--cached",
  "--deleted",
  "--modified",
  "--others",
  "--exclude-standard",
  "--",
];

/** @hime5 vpa.git.untracked */
const UNTRACKED = "? ";

/** @hime5 vpa.git.deleted */
const DELETED = "R ";

/** @hime5 vpa.git.regular-file */
const REGULAR_FILE = "H 100";

/** @hime5 vpa.git.before-path */
const BEFORE_PATH = "\t";

/** @hime5 vpa.git.undecoded */
const UNDECODED = "\uFFFD";

/** @hime5 vpa.git.entry */
interface Entry {
  readonly file: string;
  readonly state: string;
}

const entryOf = (record: string): Entry => {
  if (Str.startsWith(UNTRACKED)(record)) {
    return { file: Str.slice(UNTRACKED.length)(record), state: UNTRACKED };
  }
  const [state, ...file] = Str.split(record, BEFORE_PATH);
  return { file: Arr.join(file, BEFORE_PATH), state };
};

const isFile = (
  root: string,
  file: string,
): Effect.Effect<boolean, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* look() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { type } = yield* fs.stat(path.join(root, file));
    return type === "File";
  }).pipe(Effect.orElseSucceed(() => false));

const isInWorkingTree =
  (root: string) =>
  (entries: Arr.NonEmptyReadonlyArray<Entry>): Effect.Effect<boolean, ToolError, ToolServices> => {
    const { file } = Arr.headNonEmpty(entries);
    const states = pipe(
      entries,
      Arr.map(({ state }) => state),
    );
    if (pipe(states, Arr.some(Str.startsWith(DELETED)))) {
      return Effect.succeed(false);
    }
    if (Str.includes(UNDECODED)(file)) {
      return isFile(root, file).pipe(
        Effect.filterOrFail(
          (found) => found,
          () => checksFailed(`名前が UTF-8 ではないファイルは検査できない。名前を変える: ${file}`),
        ),
      );
    }
    if (pipe(states, Arr.every(Str.startsWith(REGULAR_FILE)))) {
      return Effect.succeed(true);
    }
    return isFile(root, file);
  };

/** @stability experimental */
export const listGitFiles: {
  (pathspecs: readonly string[]): (root: string) => Listing;
  (root: string, pathspecs: readonly string[]): Listing;
} = Fn.dual(DATA_FIRST_ARITY, (root: string, pathspecs: readonly string[]): Listing =>
  Effect.gen(function* list() {
    const output = yield* run("git", [...LIST_FILES, ...pathspecs], { cwd: root });
    const listed = pipe(
      Str.split(output, "\0"),
      Arr.filter(Str.isNonEmpty),
      Arr.map(entryOf),
      Arr.match({
        onEmpty: () => [],
        onNonEmpty: Arr.groupWith((left: Entry, right: Entry) => left.file === right.file),
      }),
    );
    const kept = yield* Effect.filter(listed, isInWorkingTree(root), {
      concurrency: CONCURRENCY,
    });
    return pipe(
      kept,
      Arr.map((entries) => Arr.headNonEmpty(entries).file),
    );
  }),
);
