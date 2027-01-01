import { run } from "@r_masseater/node-repo/process";
import { checksFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { LOG_FORMAT, commitsIn } from "./commit-log.ts";
import type { Commit } from "./commit-log.ts";

type ToolError = Effect.Error<typeof installAll>;

type Git<Success> = Effect.Effect<Success, ToolError, ChildProcessSpawner.ChildProcessSpawner>;

/** @hime5 vpa-commitlint.git-commits.no-commit-yet */
const NO_COMMIT_YET = 1;

const git = (root: string, args: readonly string[]): ReturnType<typeof run> =>
  run("git", args, { cwd: root });

const hasNoCommit = (root: string): Git<boolean> =>
  git(root, ["rev-parse", "-q", "--verify", "HEAD"]).pipe(
    Effect.as(false),
    Effect.catchIf(
      ({ code }) => code === NO_COMMIT_YET,
      () => Effect.succeed(true),
    ),
  );

const logOf = (root: string, range: string): Git<string> =>
  git(root, ["log", "-z", "--no-show-signature", `--format=${LOG_FORMAT}`, range, "--"]).pipe(
    Effect.catchTag("CommandFailed", (failure) =>
      hasNoCommit(root).pipe(
        Effect.filterOrFail(
          (none) => none,
          () => failure,
        ),
        Effect.as(""),
      ),
    ),
  );

const refuseCutHistory = (root: string, range: string): Git<void> =>
  git(root, ["rev-parse", "--is-shallow-repository"]).pipe(
    Effect.filterOrFail(
      (shallow) => shallow === "false",
      () =>
        checksFailed(
          `このクローンの履歴は ${range} の途中で切れていて、その先のコミットを調べられない。git fetch --unshallow origin で残りを取ってくる`,
        ),
    ),
    Effect.asVoid,
  );

/** @internal */
export const listCommits = (root: string, range: string): Git<readonly Commit[]> =>
  Effect.gen(function* list() {
    const log = yield* logOf(root, range);
    const commits = commitsIn(log);
    const continues = pipe(
      commits,
      Arr.every(({ hasParents }) => hasParents),
    );
    if (!continues) {
      yield* refuseCutHistory(root, range);
    }
    return commits;
  });
