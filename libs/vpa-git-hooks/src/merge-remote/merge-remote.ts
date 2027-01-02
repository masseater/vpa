import { run } from "@r_masseater/node-repo/process";
import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import type { GitServices, ToolError } from "#/git-effect.ts";
import { BRANCHES, REMOTE } from "#/remote.ts";

import { linesOf, tipsIn } from "./remote-tips.ts";
import type { Tip } from "./remote-tips.ts";
import { workTreeOf } from "./work-tree.ts";

/** @hime5 vpa-git-hooks.merge-remote.tracking */
const TRACKING = `refs/remotes/${REMOTE}/`;

/** @hime5 vpa-git-hooks.merge-remote.no-such-ref */
const NO_SUCH_REF = 1;

/** @hime5 vpa-git-hooks.merge-remote.no-such-remote */
const NO_SUCH_REMOTE = 2;

/** @hime5 vpa-git-hooks.merge-remote.shallow */
const SHALLOW = "true";

/** @hime5 vpa-git-hooks.merge-remote.fetch-retries */
const FETCH_RETRIES = 2;

type Git<Success> = Effect.Effect<Success, ToolError, GitServices>;

const git = (root: string, args: readonly string[]): ReturnType<typeof run> =>
  run("git", args, { cwd: root });

const finds = (root: string, args: readonly string[], missing: number): Git<boolean> =>
  git(root, args).pipe(
    Effect.as(true),
    Effect.catchIf(
      ({ code }) => code === missing,
      () => Effect.succeed(false),
    ),
  );

const trackingOf = (branch: string): string => `${TRACKING}${branch}`;

const shortOf = ({ branch }: Tip): string => `${REMOTE}/${branch}`;

const remoteTips = (root: string, pushed: readonly string[]): Git<readonly Tip[]> => {
  const refs = pipe(
    pushed,
    Arr.map((branch) => `${BRANCHES}${branch}`),
  );
  return git(root, ["ls-remote", "--symref", REMOTE, "HEAD", ...refs]).pipe(
    Effect.catchTag("CommandFailed", (unreadable) =>
      finds(root, ["remote", "get-url", REMOTE], NO_SUCH_REMOTE).pipe(
        Effect.filterOrFail(
          (exists) => !exists,
          () => unreadable,
        ),
        Effect.as(""),
      ),
    ),
    Effect.map((listing) => tipsIn(listing, pushed)),
  );
};

const trackingTipOf = (line: string): Tip => {
  const [oid, ref = ""] = Str.split(line, " ");
  return { branch: Str.slice(TRACKING.length)(ref), oid };
};

const trackingTips = (
  root: string,
  tips: readonly Tip[],
  options: readonly string[],
): Git<readonly Tip[]> => {
  const refs = pipe(
    tips,
    Arr.map(({ branch }) => trackingOf(branch)),
  );
  return git(root, ["for-each-ref", "--format=%(objectname) %(refname)", ...options, ...refs]).pipe(
    Effect.map((listing) => pipe(linesOf(listing), Arr.map(trackingTipOf))),
  );
};

const fetchStale: (root: string, tips: readonly Tip[]) => Git<void> = Effect.fn(
  function* fetchStale(root: string, tips: readonly Tip[]) {
    const known = yield* trackingTips(root, tips, []);
    const refspecs = pipe(
      Arr.difference(tips, known),
      Arr.map(({ branch }) => `+${BRANCHES}${branch}:${trackingOf(branch)}`),
    );
    if (Arr.isReadonlyArrayNonEmpty(refspecs)) {
      yield* git(root, ["fetch", "--quiet", REMOTE, ...refspecs]).pipe(
        Effect.retry({ times: FETCH_RETRIES }),
      );
    }
  },
);

const unmergedTips = (root: string, tips: readonly Tip[]): Git<readonly Tip[]> =>
  trackingTips(root, tips, ["--no-merged=HEAD"]);

const completeHistory = (root: string): Git<void> =>
  git(root, ["rev-parse", "--is-shallow-repository"]).pipe(
    Effect.flatMap((shallow) =>
      Effect.when(
        git(root, ["fetch", "--quiet", "--unshallow", REMOTE]),
        Effect.succeed(shallow === SHALLOW),
      ),
    ),
    Effect.asVoid,
  );

const ownCommits = (root: string): Git<readonly string[]> =>
  git(root, ["rev-parse", "--symbolic-full-name", "HEAD"]).pipe(
    Effect.flatMap((current) => git(root, ["reflog", "show", "--format=%H", current])),
    Effect.map(linesOf),
  );

const lackedTips: (
  root: string,
  tips: readonly Tip[],
  pushed: readonly string[],
) => Git<readonly Tip[]> = Effect.fn(function* lackedTips(
  root: string,
  tips: readonly Tip[],
  pushed: readonly string[],
) {
  yield* fetchStale(root, tips);
  const unseen = yield* unmergedTips(root, tips);
  if (Arr.isReadonlyArrayEmpty(unseen)) {
    return unseen;
  }
  yield* completeHistory(root);
  const unmerged = yield* unmergedTips(root, tips);
  const own = yield* ownCommits(root);
  return pipe(
    unmerged,
    Arr.filter(({ branch, oid }) => !(Arr.contains(pushed, branch) && Arr.contains(own, oid))),
  );
});

const isMerging = (root: string): Git<boolean> =>
  finds(root, ["rev-parse", "-q", "--verify", "MERGE_HEAD"], NO_SUCH_REF);

const giveUp: (root: string, name: string, reason: string) => Git<never> = Effect.fn(
  function* giveUp(root: string, name: string, reason: string) {
    const started = yield* isMerging(root);
    if (started) {
      yield* git(root, ["merge", "--abort"]);
    }
    return yield* checksFailed(
      `This branch lacks commits of ${name}, and they could not be merged. Merge them by hand, then push again.\n${reason}`,
    );
  },
);

const mergeOne =
  (root: string) =>
  (tip: Tip): Git<void> =>
    git(root, ["merge", "--no-edit", trackingOf(tip.branch)]).pipe(
      Effect.catchTag("CommandFailed", ({ message }) => giveUp(root, shortOf(tip), message)),
      Effect.asVoid,
    );

const mergeAll: (root: string, tips: readonly Tip[]) => Git<never> = Effect.fn(function* mergeAll(
  root: string,
  tips: readonly Tip[],
) {
  const named = pipe(tips, Arr.map(shortOf), Arr.join(" and "));
  const merging = yield* isMerging(root);
  if (merging) {
    return yield* checksFailed(
      `This branch lacks commits of ${named}, and a merge is in progress. Conclude it, then push again.`,
    );
  }
  const top = yield* workTreeOf(root);
  yield* Effect.forEach(tips, mergeOne(top), { concurrency: 1, discard: true });
  return yield* checksFailed(
    `Merged ${named} into this branch. Push again so the merged tree is checked and pushed.`,
  );
});

/** @internal */
export const mergeRemote: (root: string, pushed: readonly string[]) => Git<void> = Effect.fn(
  function* mergeRemote(root: string, pushed: readonly string[]) {
    const tips = yield* remoteTips(root, pushed);
    const lacked = yield* Arr.match(tips, {
      onEmpty: () => Effect.succeed([]),
      onNonEmpty: (known) => lackedTips(root, known, pushed),
    });
    return yield* Arr.match(lacked, {
      onEmpty: () => Effect.void,
      onNonEmpty: (behind) => mergeAll(root, behind),
    });
  },
);
