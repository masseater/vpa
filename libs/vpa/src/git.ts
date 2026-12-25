import { run } from "@r_masseater/node-repo/process";
import { withoutSuffix } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Function as Fn,
  Option,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { checksFailed } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import type { ToolServices } from "./tool.ts";

/**
 * @hime5 vpa.git.git-entry
 * @stability experimental
 */
export interface GitEntry {
  readonly path: string;
  readonly kind: (typeof KINDS_BY_MODE)[keyof typeof KINDS_BY_MODE];
}

/** @hime5 vpa.git.entry-listing */
type EntryListing = Effect.Effect<readonly GitEntry[], ToolError, ToolServices>;

/** @hime5 vpa.git.file-listing */
type FileListing = Effect.Effect<readonly string[], ToolError, ToolServices>;

/** @hime5 vpa.git.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa.git.concurrency */
const CONCURRENCY = 64;

/** @hime5 vpa.git.list-files */
const LIST_FILES = [
  "ls-files",
  "-z",
  "-v",
  "--stage",
  "--cached",
  "--deleted",
  "--modified",
  "--others",
  "--exclude-standard",
  "--",
];

/** @hime5 vpa.git.untracked */
const UNTRACKED = "?";

/** @hime5 vpa.git.deleted */
const DELETED = "R";

/** @hime5 vpa.git.unchanged */
const UNCHANGED = "H";

/** @hime5 vpa.git.after-word */
const AFTER_WORD = " ";

/** @hime5 vpa.git.before-path */
const BEFORE_PATH = "\t";

/** @hime5 vpa.git.folder-end */
const FOLDER_END = "/";

/** @hime5 vpa.git.undecoded */
const UNDECODED = "\uFFFD";

/** @hime5 vpa.git.mode-type-length */
const MODE_TYPE_LENGTH = 3;

/** @hime5 vpa.git.kinds-by-mode */
const KINDS_BY_MODE = {
  "100": "file",
  "120": "link",
  "160": "submodule",
} as const;

/** @hime5 vpa.git.record */
interface GitRecord {
  readonly file: string;
  readonly tag: string;
  readonly kind: Option.Option<GitEntry["kind"]>;
}

const recordOf = (record: string): GitRecord => {
  const [tag, mode = ""] = Str.split(record, AFTER_WORD);
  if (tag === UNTRACKED) {
    const file = Str.slice(`${UNTRACKED}${AFTER_WORD}`.length)(record);
    return { file, tag, kind: Option.none() };
  }
  const [, ...file] = Str.split(record, BEFORE_PATH);
  return {
    file: Arr.join(file, BEFORE_PATH),
    tag,
    kind: Rec.get<string, GitEntry["kind"]>(KINDS_BY_MODE, Str.takeLeft(MODE_TYPE_LENGTH)(mode)),
  };
};

const isRepository = ({ tag, kind }: GitRecord): boolean =>
  tag === UNTRACKED || Option.contains(kind, "submodule");

const kindOnDisk = (
  root: string,
  record: GitRecord,
): Effect.Effect<Option.Option<GitEntry["kind"]>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* look() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { type } = yield* fs.lstat(path.join(root, record.file));
    return pipe(
      Rec.get<string, GitEntry["kind"]>(
        { File: "file", SymbolicLink: "link", Directory: "submodule" },
        type,
      ),
      Option.filter((kind) => kind !== "submodule" || isRepository(record)),
    );
  }).pipe(Effect.orElseSucceed(() => Option.none()));

const kindOf =
  (root: string) =>
  (
    records: Arr.NonEmptyReadonlyArray<GitRecord>,
  ): Effect.Effect<Option.Option<GitEntry["kind"]>, ToolError, ToolServices> => {
    const record = Arr.headNonEmpty(records);
    const tags = pipe(
      records,
      Arr.map(({ tag }) => tag),
    );
    if (Arr.contains(tags, DELETED)) {
      return Effect.succeedNone;
    }
    const isDecoded = !Str.includes(UNDECODED)(record.file);
    if (
      isDecoded &&
      pipe(
        tags,
        Arr.every((tag) => tag === UNCHANGED),
      )
    ) {
      return Effect.succeed(record.kind);
    }
    return kindOnDisk(root, record).pipe(
      Effect.filterOrFail(
        (kind) => isDecoded || Option.isSome(kind),
        () =>
          checksFailed(`名前が UTF-8 ではないファイルは検査できない。名前を変える: ${record.file}`),
      ),
    );
  };

const entryIn =
  (root: string) =>
  (
    records: Arr.NonEmptyReadonlyArray<GitRecord>,
  ): Effect.Effect<Option.Option<GitEntry>, ToolError, ToolServices> => {
    const { file } = Arr.headNonEmpty(records);
    const path = withoutSuffix(FOLDER_END)(file);
    return kindOf(root)(records).pipe(Effect.map(Option.map((kind) => ({ path, kind }))));
  };

/** @stability experimental */
export const listGitEntries: {
  (pathspecs: readonly string[]): (root: string) => EntryListing;
  (root: string, pathspecs: readonly string[]): EntryListing;
} = Fn.dual(DATA_FIRST_ARITY, (root: string, pathspecs: readonly string[]): EntryListing =>
  Effect.gen(function* list() {
    const output = yield* run("git", [...LIST_FILES, ...pathspecs], { cwd: root });
    const records = pipe(
      Str.split(output, "\0"),
      Arr.filter(Str.isNonEmpty),
      Arr.map(recordOf),
      Arr.match({
        onEmpty: () => [],
        onNonEmpty: Arr.groupWith((left: GitRecord, right: GitRecord) => left.file === right.file),
      }),
    );
    const entries = yield* Effect.forEach(records, entryIn(root), { concurrency: CONCURRENCY });
    return Arr.getSomes(entries);
  }),
);

const leadsToFile =
  (root: string) =>
  ({ path: file, kind }: GitEntry): Effect.Effect<boolean, never, ToolServices> => {
    if (kind !== "link") {
      return Effect.succeed(kind === "file");
    }
    return Effect.gen(function* follow() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { type } = yield* fs.stat(path.join(root, file));
      return type === "File";
    }).pipe(Effect.orElseSucceed(() => false));
  };

/** @stability experimental */
export const filesAmong: {
  (entries: readonly GitEntry[]): (root: string) => FileListing;
  (root: string, entries: readonly GitEntry[]): FileListing;
} = Fn.dual(DATA_FIRST_ARITY, (root: string, entries: readonly GitEntry[]): FileListing =>
  Effect.map(
    Effect.filter(entries, leadsToFile(root), { concurrency: CONCURRENCY }),
    Arr.map(({ path }) => path),
  ),
);

/** @stability experimental */
export const listGitFiles: {
  (pathspecs: readonly string[]): (root: string) => FileListing;
  (root: string, pathspecs: readonly string[]): FileListing;
} = Fn.dual(DATA_FIRST_ARITY, (root: string, pathspecs: readonly string[]): FileListing =>
  Effect.flatMap(listGitEntries(root, pathspecs), (entries) => filesAmong(root, entries)),
);
