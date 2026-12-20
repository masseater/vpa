import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandEffect } from "#/command.ts";
import { checksFailed } from "#/errors.ts";

/** @hime5 vite-plus-adopt.merge-remote.success */
const SUCCESS = 0;

/** @hime5 vite-plus-adopt.merge-remote.remote */
const REMOTE = "origin";

/** @hime5 vite-plus-adopt.merge-remote.detached */
const DETACHED = "HEAD";

/** @hime5 vite-plus-adopt.merge-remote.fallback-base */
const FALLBACK_BASE = "main";

/** @hime5 vite-plus-adopt.merge-remote.head-ref-prefix */
const HEAD_REF_PREFIX = "ref: refs/heads/";

/** @hime5 vite-plus-adopt.merge-remote.symref-fields */
const SYMREF_FIELDS = 2;

type Spawned<Success> = Effect.Effect<
  Success,
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
>;

const succeeded = (root: string, args: readonly string[]): Spawned<boolean> =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) =>
      spawner.exitCode(ChildProcess.make("git", args, { cwd: root, stdout: "ignore" })),
    ),
    Effect.map((code) => code === SUCCESS),
  );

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

const headBranchOn = (line: string): Option.Option<string> => {
  if (!Str.startsWith(HEAD_REF_PREFIX)(line)) {
    return Option.none();
  }
  const fields = pipe(
    Str.slice(HEAD_REF_PREFIX.length)(line),
    Str.split(/\s+/u),
    Arr.filter(Str.isNonEmpty),
  );
  const [branch, target] = fields;
  return Option.liftPredicate(
    branch ?? "",
    (value) => fields.length === SYMREF_FIELDS && Str.isNonEmpty(value) && target === DETACHED,
  );
};

/** @internal */
export const defaultBranchOf = (listing: string): string =>
  pipe(
    Str.split("\n")(listing),
    Arr.findFirst(headBranchOn),
    Option.getOrElse(() => FALLBACK_BASE),
  );

const wasLocalTip = (root: string, branch: string): Spawned<boolean> =>
  Effect.gen(function* reflog() {
    const tip = yield* gitText(root, ["rev-parse", `${REMOTE}/${branch}`]);
    const history = yield* gitText(root, ["reflog", "show", "--format=%H", `refs/heads/${branch}`]);
    return (
      Option.isSome(tip) &&
      Option.exists(history, (lines) => Arr.contains(Str.split(lines, "\n"), tip.value))
    );
  });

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

/** @internal */
export const mergeRemote = (root: string): CommandEffect =>
  gitText(root, ["rev-parse", "--abbrev-ref", "HEAD"]).pipe(
    Effect.map(Option.filter((branch) => branch !== DETACHED)),
    Effect.flatMap(
      Option.match({ onNone: () => Effect.void, onSome: (branch) => mergeBehind(root, branch) }),
    ),
  );
