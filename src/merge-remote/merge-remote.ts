import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandEffect } from "#/command.ts";
import { checksFailed } from "#/errors.ts";

/**
 * Exit code git returns when a command worked.
 * @hime5 vite-plus-adopt.merge-remote.success
 */
const SUCCESS = 0;

/**
 * Name of the git remote whose branches are fetched and merged before a push.
 * @hime5 vite-plus-adopt.merge-remote.remote
 */
const REMOTE = "origin";

/**
 * What git prints for the current branch when HEAD points at a commit instead of a branch, in which
 * case nothing is merged.
 * @hime5 vite-plus-adopt.merge-remote.detached
 */
const DETACHED = "HEAD";

/**
 * Base branch assumed when the remote does not say which branch is its default.
 * @hime5 vite-plus-adopt.merge-remote.fallback-base
 */
const FALLBACK_BASE = "main";

/**
 * Pattern that picks the remote's default branch out of the symbolic HEAD line of git ls-remote.
 * @hime5 vite-plus-adopt.merge-remote.default-branch
 */
const DEFAULT_BRANCH = /^ref: refs\/heads\/(?<branch>\S+)\s+HEAD$/mu;

/** Effect that runs git as a child process and can fail on the platform side. */
type Spawned<Success> = Effect.Effect<
  Success,
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
>;

/** Runs git in the repository and tells whether it exited cleanly, discarding its output. */
const succeeded = (root: string, args: readonly string[]): Spawned<boolean> =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) =>
      spawner.exitCode(ChildProcess.make("git", args, { cwd: root, stdout: "ignore" })),
    ),
    Effect.map((code) => code === SUCCESS),
  );

/** Runs git and returns its trimmed output, or nothing when git fails. */
const gitText = (
  root: string,
  args: readonly string[],
): Effect.Effect<Option.Option<string>, never, ChildProcessSpawner.ChildProcessSpawner> =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) => spawner.string(ChildProcess.make("git", args, { cwd: root }))),
    Effect.map(Str.trim),
    Effect.asSome,
    Effect.orElseSucceed(() => Option.none<string>()),
  );

/**
 * Reads the remote's default branch from git ls-remote output, falling back to main.
 * @internal
 */
export const defaultBranchOf = (listing: string): string =>
  pipe(
    Option.fromNullishOr(DEFAULT_BRANCH.exec(listing)),
    Option.flatMapNullishOr((match) => match.groups),
    Option.flatMapNullishOr((groups) => groups["branch"]),
    Option.getOrElse(() => FALLBACK_BASE),
  );

/**
 * Tells whether the remote's tip of a branch was once the local tip, meaning the remote branch was
 * rewritten locally rather than advanced by someone else.
 */
const wasLocalTip = (root: string, branch: string): Spawned<boolean> =>
  Effect.gen(function* reflog() {
    const tip = yield* gitText(root, ["rev-parse", `${REMOTE}/${branch}`]);
    const history = yield* gitText(root, ["reflog", "show", "--format=%H", `refs/heads/${branch}`]);
    return (
      Option.isSome(tip) &&
      Option.exists(history, (lines) => Arr.contains(Str.split(lines, "\n"), tip.value))
    );
  });

/**
 * Fetches a remote branch and tells whether it holds commits the local HEAD lacks that were not
 * deliberately rewritten away.
 */
const isBehind =
  (root: string, current: string) =>
  (branch: string): Spawned<boolean> =>
    Effect.gen(function* behind() {
      const fetched = yield* succeeded(root, [
        "fetch",
        "--quiet",
        REMOTE,
        `+refs/heads/${branch}:refs/remotes/${REMOTE}/${branch}`,
      ]);
      if (!fetched) {
        return false;
      }
      const contained = yield* succeeded(root, [
        "merge-base",
        "--is-ancestor",
        `${REMOTE}/${branch}`,
        "HEAD",
      ]);
      if (contained) {
        return false;
      }
      if (branch !== current) {
        return true;
      }
      const rewritten = yield* wasLocalTip(root, branch);
      return !rewritten;
    });

/**
 * Merges remote branches into the current one and stops the push either way, asking for a new push
 * after a clean merge or for manual resolution after a conflict.
 */
const mergeRefs = (root: string, branch: string, refs: readonly string[]): CommandEffect =>
  Effect.gen(function* merge() {
    const named = pipe(refs, Arr.join(" and "));
    const merged = yield* succeeded(root, ["merge", "--no-edit", ...refs]);
    if (merged) {
      return yield* checksFailed(
        `Merged ${named} into ${branch}. Push again so the merged tree is checked and pushed.`,
      );
    }
    yield* succeeded(root, ["merge", "--abort"]);
    return yield* checksFailed(
      `${named} has commits that conflict with this branch. Merge it, resolve the conflicts, and push again.`,
    );
  });

/**
 * Merges the remote default branch and the remote copy of the current branch when either is ahead
 * of HEAD.
 */
const mergeBehind = (root: string, branch: string): CommandEffect =>
  Effect.gen(function* behind() {
    const listing = yield* gitText(root, ["ls-remote", "--symref", REMOTE, "HEAD"]);
    const base = listing.pipe(
      Option.getOrElse(() => ""),
      defaultBranchOf,
    );
    const stale = yield* Effect.filter(Arr.dedupe([base, branch]), isBehind(root, branch));
    const refs = pipe(
      stale,
      Arr.map((name) => `${REMOTE}/${name}`),
    );
    return yield* Arr.match(refs, {
      onEmpty: () => Effect.void,
      onNonEmpty: (named) => mergeRefs(root, branch, named),
    });
  });

/**
 * Pre-push step that brings in commits pushed elsewhere so the checked tree matches what the push
 * will produce; skipped on a detached HEAD.
 * @internal
 */
export const mergeRemote = (root: string): CommandEffect =>
  gitText(root, ["rev-parse", "--abbrev-ref", "HEAD"]).pipe(
    Effect.map(Option.filter((branch) => branch !== DETACHED)),
    Effect.flatMap(
      Option.match({ onNone: () => Effect.void, onSome: (branch) => mergeBehind(root, branch) }),
    ),
  );
