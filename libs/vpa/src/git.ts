import { Effect, Array as Arr, String as Str, pipe, Function as Fn } from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** @hime5 vpa.git.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @stability experimental */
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
