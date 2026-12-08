import { makeDetector } from "@r_masseater/h56m";
import type { Finding as SecretFinding, GitSource, H56mConfig } from "@r_masseater/h56m";
import {
  Array as Arr,
  Boolean as Bool,
  Effect,
  Function as Fn,
  Option,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CheckError, CheckServices } from "#/check/index.ts";
import { withSection } from "#/check/index.ts";
import { toolFailed } from "#/errors.ts";
import { reportOf } from "#/report.ts";
import type { Finding, Report } from "#/report.ts";

/**
 * Argument count that tells the dual staged scan it was called with the config first.
 * @hime5 vite-plus-adopt.secret-checks.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Length of the abbreviated commit hash shown in a secret finding.
 * @hime5 vite-plus-adopt.secret-checks.short-commit
 */
const SHORT_COMMIT = 12;

/**
 * Offset where the abbreviated commit hash begins.
 * @hime5 vite-plus-adopt.secret-checks.hash-start
 */
const START = 0;

/**
 * Exit code git gives when the promisor setting exists, meaning a partial clone.
 * @hime5 vite-plus-adopt.secret-checks.success-exit
 */
const SUCCESS = 0;

/**
 * Separator between base and head in a git revision range.
 * @hime5 vite-plus-adopt.secret-checks.range-separator
 */
const RANGE = "..";

/**
 * Current commit, scanned when no range is given or history is incomplete.
 * @hime5 vite-plus-adopt.secret-checks.head
 */
const HEAD = "HEAD";

/** Tells whether the clone is shallow or partial, where walking the full history would fail. */
const lacksHistory = (
  root: string,
): Effect.Effect<boolean, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* history() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const shallow = yield* spawner.string(
      ChildProcess.make("git", ["rev-parse", "--is-shallow-repository"], { cwd: root }),
    );
    const promisor = yield* spawner.exitCode(
      ChildProcess.make("git", ["config", "--get", "remote.origin.promisor"], { cwd: root }),
    );
    return Str.trim(shallow) === "true" || promisor === SUCCESS;
  });

/** Turns a revision range into the commits to scan, with an optional base. */
const historyOf = (range: string): GitSource =>
  pipe(
    Str.split(range, RANGE),
    Arr.match({
      onEmpty: (): GitSource => ({ type: "history", head: HEAD }),
      onNonEmpty: ([base, ...rest]): GitSource =>
        Arr.match(rest, {
          onEmpty: (): GitSource => ({ type: "history", head: range }),
          onNonEmpty: ([head]): GitSource => ({ type: "history", bases: [base], head }),
        }),
    }),
  );

/** Picks a snapshot of the current commit for incomplete clones, otherwise the commit history. */
const sourceOf = (partial: boolean, range: string): GitSource =>
  Bool.match(partial, {
    onTrue: (): GitSource => ({ type: "snapshot", revision: HEAD }),
    onFalse: () => historyOf(range),
  });

/** Adds the short hash of the commit a secret was found in, when known. */
const commitOf = (secret: SecretFinding): string =>
  pipe(
    Option.fromNullishOr(secret.commit),
    Option.map((commit) => ` (commit ${Str.slice(START, SHORT_COMMIT)(commit)})`),
    Option.getOrElse(() => ""),
  );

/** Converts a secret detection into a report finding that shows a digest instead of the secret. */
const findingOf = (secret: SecretFinding): Finding => ({
  rule: secret.rule,
  file: secret.path,
  line: secret.line,
  column: secret.column,
  message: `${secret.description} sha256:${secret.digest}${commitOf(secret)}`,
});

/** Runs the secret detector over a git source and reports what it finds. */
const scan = (
  config: H56mConfig,
  root: string,
  source: GitSource,
): Effect.Effect<Report, CheckError> =>
  Effect.gen(function* scanSource() {
    const detector = yield* makeDetector(config);
    const found = yield* detector.scanGit({ root, source });
    return reportOf(pipe(found, Arr.map(findingOf)));
  }).pipe(Effect.mapError(toolFailed("h56m")));

/**
 * Repository check that scans commit history for leaked secrets with h56m.
 * @internal
 */
export const h56mCheck = withSection("h56m", (config, { root, range }) =>
  lacksHistory(root).pipe(
    Effect.flatMap((partial) => scan(config, root, sourceOf(partial, range))),
  ),
);

/**
 * Scans staged changes for secrets before they are committed.
 * @internal
 */
export const scanStagedSecrets: {
  (root: string): (config: H56mConfig) => Effect.Effect<Report, CheckError, CheckServices>;
  (config: H56mConfig, root: string): Effect.Effect<Report, CheckError, CheckServices>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (config: H56mConfig, root: string): Effect.Effect<Report, CheckError, CheckServices> =>
    scan(config, root, { type: "staged" }),
);
