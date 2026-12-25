import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 vpa-git-hooks.remote-tips.head */
const HEAD = "HEAD";

/**
 * @hime5 vpa-git-hooks.remote-tips.branches
 * @internal
 */
export const BRANCHES = "refs/heads/";

/** @hime5 vpa-git-hooks.remote-tips.symbolic */
const SYMBOLIC = "ref: ";

/** @hime5 vpa-git-hooks.remote-tips.symbolic-branch */
const SYMBOLIC_BRANCH = `${SYMBOLIC}${BRANCHES}`;

/** @hime5 vpa-git-hooks.remote-tips.tip */
export interface Tip {
  readonly branch: string;
  readonly oid: string;
}

/** @internal */
export const linesOf = (text: string): readonly string[] =>
  pipe(Str.split(text, "\n"), Arr.filter(Str.isNonEmpty));

/** @internal */
export const tipsIn = (listing: string, pushed: readonly string[]): readonly Tip[] => {
  const rows = pipe(linesOf(listing), Arr.map(Str.split("\t")));
  const valuesOf = (ref: string): readonly string[] =>
    pipe(
      rows,
      Arr.filter(([, name]) => name === ref),
      Arr.map(([value]) => value),
    );
  const tipOf =
    (ref: string) =>
    (branch: string): Option.Option<Tip> =>
      pipe(
        valuesOf(ref),
        Arr.findFirst((value) => !Str.startsWith(SYMBOLIC)(value)),
        Option.map((oid) => ({ branch, oid })),
      );
  const defaultTip = pipe(
    valuesOf(HEAD),
    Arr.findFirst(Str.startsWith(SYMBOLIC_BRANCH)),
    Option.map(Str.slice(SYMBOLIC_BRANCH.length)),
    Option.flatMap(tipOf(HEAD)),
  );
  const pushedTips = pipe(
    pushed,
    Arr.flatMap((branch) => Option.toArray(tipOf(`${BRANCHES}${branch}`)(branch))),
  );
  return Arr.dedupeWith(
    [...Option.toArray(defaultTip), ...pushedTips],
    (left, right) => left.branch === right.branch,
  );
};
