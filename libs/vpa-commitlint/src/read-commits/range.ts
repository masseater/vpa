import { run } from "@r_masseater/node-repo/process";
import { checksFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Config, Effect, Option, String as Str } from "effect";
import type { ChildProcessSpawner } from "effect/process";

type ToolError = Effect.Error<typeof installAll>;

type Git<Success> = Effect.Effect<Success, ToolError, ChildProcessSpawner.ChildProcessSpawner>;

/** @hime5 vpa-commitlint.range.default-branches */
const DEFAULT_BRANCHES = [
  "refs/remotes/origin/HEAD",
  "refs/remotes/origin/main",
  "refs/remotes/origin/master",
];

/** @hime5 vpa-commitlint.range.no-commit */
const NO_COMMIT = /^0+$/u;

/** @hime5 vpa-commitlint.range.not-found */
const NOT_FOUND = 1;

/** @hime5 vpa-commitlint.range.whole-history */
const WHOLE_HISTORY = "HEAD";

const givenBase = (root: string, revision: string): Git<Option.Option<string>> => {
  if (NO_COMMIT.test(revision)) {
    return Effect.succeedNone;
  }
  return run("git", ["rev-parse", "-q", "--verify", `${revision}^{commit}`], { cwd: root }).pipe(
    Effect.asSome,
    Effect.catchIf(
      ({ code }) => code === NOT_FOUND,
      () =>
        checksFailed(
          `VPA_BASE の ${revision} がこのクローンに無い。git fetch で取ってくるか、VPA_BASE を直す`,
        ),
    ),
  );
};

const defaultBase = (root: string): Git<Option.Option<string>> =>
  run("git", ["for-each-ref", "--format=%(refname)", ...DEFAULT_BRANCHES], { cwd: root }).pipe(
    Effect.map((listing) => Arr.intersection(DEFAULT_BRANCHES, Str.split(listing, "\n"))),
    Effect.map(Arr.head),
  );

/** @internal */
export const resolveRange = (root: string): Git<string> =>
  Effect.gen(function* range() {
    const given = yield* Config.option(Config.String("VPA_BASE")).pipe(Effect.orDie);
    const base = yield* Option.match(given, {
      onNone: () => defaultBase(root),
      onSome: (revision) => givenBase(root, revision),
    });
    return Option.match(base, {
      onNone: () => WHOLE_HISTORY,
      onSome: (revision) => `${revision}..${WHOLE_HISTORY}`,
    });
  });
