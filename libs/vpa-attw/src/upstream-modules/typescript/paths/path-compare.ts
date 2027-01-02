import { Array as Arr, Option, String as Str, pipe } from "effect";

import { dual2 } from "#/upstream-modules/typescript/dual.ts";

import { getRootLength } from "./path-roots.ts";
import { getPathComponents, hasRelativeSegment, reducePathComponents } from "./paths.ts";

/** @hime5 vpa-attw.path-compare.same-order */
const SAME_ORDER = 0;

/** @hime5 vpa-attw.path-compare.path-start */
const PATH_START = 0;

/** @hime5 vpa-attw.path-compare.root-part */
const ROOT_PART = 1;

const compareStrings = (left: string, right: string): number =>
  Math.sign(Number(left > right) - Number(left < right));

const compareCaseInsensitive = (left: string, right: string): number =>
  compareStrings(Str.toUpperCase(left), Str.toUpperCase(right));

const compareComponents = (left: readonly string[], right: readonly string[]): number =>
  pipe(
    Arr.zip(left, right),
    Arr.drop(ROOT_PART),
    Arr.map(([leftComponent, rightComponent]) =>
      compareCaseInsensitive(leftComponent, rightComponent),
    ),
    Arr.findFirst((result) => result !== SAME_ORDER),
    Option.getOrElse(() => Math.sign(left.length - right.length)),
  );

const compareRests = (left: string, right: string): number => {
  if (!hasRelativeSegment(left) && !hasRelativeSegment(right)) {
    return compareCaseInsensitive(left, right);
  }
  return compareComponents(
    reducePathComponents(getPathComponents(left)),
    reducePathComponents(getPathComponents(right)),
  );
};

export const comparePathsCaseInsensitive = dual2((left: string, right: string): number => {
  const leftRoot = Str.slice(PATH_START, getRootLength(left))(left);
  const rightRoot = Str.slice(PATH_START, getRootLength(right))(right);
  return Option.liftPredicate(
    compareCaseInsensitive(leftRoot, rightRoot),
    (result) => result !== SAME_ORDER,
  ).pipe(
    Option.getOrElse(() =>
      compareRests(Str.slice(leftRoot.length)(left), Str.slice(rightRoot.length)(right)),
    ),
  );
});
