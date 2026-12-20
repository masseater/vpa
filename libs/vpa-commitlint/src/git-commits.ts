import { Effect, Array as Arr, Option, String as Str, pipe, Function as Fn } from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** @hime5 vpa-commitlint.git-commits.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa-commitlint.git-commits.field-separator */
const FIELD = "\u001F";

/** @hime5 vpa-commitlint.git-commits.subject-end */
const SUBJECT_END = "\n";

/** @hime5 vpa-commitlint.git-commits.record-start */
const START = 0;

/**
 * @hime5 vpa-commitlint.git-commits.commit-text
 * @internal
 */
export interface CommitText {
  readonly source: string;
  readonly message: string;
}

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

/** @internal */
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
