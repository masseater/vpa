import { Config, Effect, Option } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** @hime5 vpa-commitlint.range.default-branches */
const DEFAULT_BRANCHES = ["origin/HEAD", "origin/main", "origin/master"];

/** @hime5 vpa-commitlint.range.resolved */
const RESOLVED = 0;

/** @hime5 vpa-commitlint.range.whole-history */
const WHOLE_HISTORY = "HEAD";

const isCommit = (
  root: string,
  revision: string,
): Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* verify() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const exitCode = yield* spawner.exitCode(
      ChildProcess.make("git", ["rev-parse", "-q", "--verify", `${revision}^{commit}`], {
        cwd: root,
      }),
    );
    return exitCode === RESOLVED;
  }).pipe(Effect.orElseSucceed(() => false));

/** @internal */
export const resolveRange = (
  root: string,
): Effect.Effect<string, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* range() {
    const configured = yield* Config.option(Config.String("VPA_BASE")).pipe(Effect.orDie);
    const candidates = [...Option.toArray(configured), ...DEFAULT_BRANCHES];
    const base = yield* Effect.findFirst(candidates, (revision) => isCommit(root, revision));
    return Option.match(base, {
      onNone: () => WHOLE_HISTORY,
      onSome: (revision) => `${revision}..HEAD`,
    });
  });
