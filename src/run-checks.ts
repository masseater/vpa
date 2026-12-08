import type { Stdio } from "effect";
import { Config, Effect, Option, Array as Arr, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CheckContext, CheckError, CheckServices, NamedCheck } from "#/check/index.ts";
import { checksFailed } from "#/errors.ts";
import { writeTo } from "#/output.ts";
import { describeReport } from "#/report.ts";
import type { Report } from "#/report.ts";
import { loadViteConfig } from "#/vite-config/index.ts";

import { CHECKS } from "./checks.ts";

/**
 * Remote branches tried in order as the base of the checked commit range.
 * @hime5 vite-plus-adopt.run-checks.default-branches
 */
const DEFAULT_BRANCHES = ["origin/HEAD", "origin/main", "origin/master"];

/**
 * Exit code of git rev-parse when the revision names a commit.
 * @hime5 vite-plus-adopt.run-checks.resolved
 */
const RESOLVED = 0;

/**
 * Range that covers all history, used when no base branch exists.
 * @hime5 vite-plus-adopt.run-checks.whole-history
 */
const WHOLE_HISTORY = "HEAD";

/** Tells whether a revision names a commit in the repository. */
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

/** Commit range to check, from VPA_BASE or the first default branch that exists up to HEAD. */
const resolveRange = (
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

/** A check's name with the report it produced. */
interface Outcome {
  readonly name: string;
  readonly report: Report;
}

/** Status line of one check's outcome. */
const describe = ({ name, report }: Outcome): string => describeReport(name, report);

/** Runs one check, naming its report when the check applies. */
const runCheck =
  (context: CheckContext) =>
  ({ name, run }: NamedCheck): Effect.Effect<Option.Option<Outcome>, CheckError, CheckServices> =>
    run(context).pipe(Effect.map(Option.map((report) => ({ name, report }))));

/**
 * Runs every configured check at once, prints their status and fails listing the checks that
 * failed.
 * @internal
 */
export const runAllChecks = (
  root: string,
): Effect.Effect<void, CheckError, CheckServices | Stdio.Stdio> =>
  Effect.gen(function* all() {
    const config = yield* loadViteConfig(root);
    const range = yield* resolveRange(root);
    const outcomes = yield* pipe(
      CHECKS,
      Effect.forEach(runCheck({ root, config, range }), { concurrency: "unbounded" }),
      Effect.map(Arr.getSomes),
    );
    yield* writeTo("stdout", `${pipe(outcomes, Arr.map(describe), Arr.join("\n"))}\n`);
    return yield* pipe(
      outcomes,
      Arr.filter(({ report }) => !report.valid),
      Arr.map(({ name }) => name),
      Arr.match({
        onEmpty: () => Effect.void,
        onNonEmpty: (failed) => Effect.fail(checksFailed(`Failed: ${Arr.join(failed, ", ")}`)),
      }),
    );
  });
