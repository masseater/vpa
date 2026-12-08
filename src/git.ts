import { Effect, Array as Arr, Option, String as Str, pipe, Function as Fn } from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/**
 * Argument count at which the dual git helpers are called data-first with the root given.
 * @hime5 vite-plus-adopt.git.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Lists tracked and untracked but not ignored files matching pathspecs under a repository root,
 * through git ls-files.
 * @internal
 */
export const listGitFiles: {
  (
    pathspecs: readonly string[],
  ): (
    root: string,
  ) => Effect.Effect<
    readonly string[],
    PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  (
    root: string,
    pathspecs: readonly string[],
  ): Effect.Effect<
    readonly string[],
    PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner
  >;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (
    root: string,
    pathspecs: readonly string[],
  ): Effect.Effect<
    readonly string[],
    PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner
  > =>
    Effect.gen(function* list() {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const output = yield* spawner.string(
        ChildProcess.make(
          "git",
          [
            "-c",
            "core.quotePath=false",
            "ls-files",
            "-co",
            "--exclude-standard",
            "-z",
            "--",
            ...pathspecs,
          ],
          { cwd: root },
        ),
      );
      return pipe(Str.split(output, "\0"), Arr.filter(Str.isNonEmpty));
    }),
);

/**
 * Unit separator that the git log format puts between a commit's short hash and its message.
 * @hime5 vite-plus-adopt.git.field-separator
 */
const FIELD = "\u001F";

/**
 * Line break that ends a commit message's subject line.
 * @hime5 vite-plus-adopt.git.subject-end
 */
const SUBJECT_END = "\n";

/**
 * Offset where a git log record begins, used to slice out the commit hash.
 * @hime5 vite-plus-adopt.git.record-start
 */
const START = 0;

/**
 * Full message of one commit with a label naming the commit by hash and subject.
 * @internal
 */
export interface CommitText {
  readonly source: string;
  readonly message: string;
}

/**
 * Splits one git log record into the commit's label and its message, if the record has a separator.
 */
const commitTextOf = (record: string): Option.Option<CommitText> =>
  pipe(
    Str.indexOf(FIELD)(record),
    Option.map((at) => {
      const commit = Str.slice(START, at)(record);
      const message = Str.slice(at + FIELD.length)(record);
      const lines = Str.split(message, SUBJECT_END);
      return { source: `${commit} ${Arr.headNonEmpty(lines)}`, message };
    }),
  );

/**
 * Reads the messages of the first-parent commits in a revision range, so commit message checks can
 * run on them.
 * @internal
 */
export const listCommitMessages: {
  (
    range: string,
  ): (
    root: string,
  ) => Effect.Effect<
    readonly CommitText[],
    PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  (
    root: string,
    range: string,
  ): Effect.Effect<
    readonly CommitText[],
    PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner
  >;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (
    root: string,
    range: string,
  ): Effect.Effect<
    readonly CommitText[],
    PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner
  > =>
    Effect.gen(function* messages() {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const output = yield* spawner.string(
        ChildProcess.make(
          "git",
          ["log", "-z", "--first-parent", "--format=%h%x1f%B", range, "--"],
          {
            cwd: root,
          },
        ),
      );
      return pipe(
        Str.split(output, "\0"),
        Arr.filter(Str.isNonEmpty),
        Arr.flatMap((record) => Option.toArray(commitTextOf(record))),
      );
    }),
);
