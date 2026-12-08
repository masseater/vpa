import { Array as Arr, Option, String as Str, pipe, Function as Fn } from "effect";

import { getRootLength } from "./path-roots.ts";
import { RELATIVE_SEGMENT, getPathComponents, reducePathComponents } from "./paths.ts";

/**
 * Argument count at which the path comparison runs directly instead of returning a curried
 * function.
 * @hime5 vite-plus-adopt.path-compare.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Index of the start of a path and the result meaning two parts compare equal.
 * @hime5 vite-plus-adopt.path-compare.first
 */
const FIRST = 0;

/**
 * Index of the first path component after the root, where the component comparison starts.
 * @hime5 vite-plus-adopt.path-compare.second
 */
const SECOND = 1;

/** Orders two strings by code unit, giving -1, 0 or 1. */
const compareStrings = (left: string, right: string): number =>
  Math.sign(Number(left > right) - Number(left < right));

/** Orders two strings ignoring letter case. */
const compareCaseInsensitive = (left: string, right: string): number =>
  compareStrings(Str.toUpperCase(left), Str.toUpperCase(right));

/** Orders two lists of path segments by their first differing segment, then by length. */
const compareComponents = (left: readonly string[], right: readonly string[]): number =>
  pipe(
    Arr.zip(left, right),
    Arr.drop(SECOND),
    Arr.map(([leftComponent, rightComponent]) =>
      compareCaseInsensitive(leftComponent, rightComponent),
    ),
    Arr.findFirst((result) => result !== FIRST),
    Option.getOrElse(() => Math.sign(left.length - right.length)),
  );

/** Orders the parts after the root, normalizing dot segments only when either has them. */
const compareRests = (left: string, right: string): number => {
  if (!RELATIVE_SEGMENT.test(left) && !RELATIVE_SEGMENT.test(right)) {
    return compareCaseInsensitive(left, right);
  }
  return compareComponents(
    reducePathComponents(getPathComponents(left)),
    reducePathComponents(getPathComponents(right)),
  );
};

/** Orders two paths ignoring case, roots first, as the TypeScript API does. */
export const comparePathsCaseInsensitive: {
  (right: string): (left: string) => number;
  (left: string, right: string): number;
} = Fn.dual(DATA_FIRST_ARITY, (left: string, right: string): number => {
  const leftRoot = Str.slice(FIRST, getRootLength(left))(left);
  const rightRoot = Str.slice(FIRST, getRootLength(right))(right);
  return Option.liftPredicate(
    compareCaseInsensitive(leftRoot, rightRoot),
    (result) => result !== FIRST,
  ).pipe(
    Option.getOrElse(() =>
      compareRests(Str.slice(leftRoot.length)(left), Str.slice(rightRoot.length)(right)),
    ),
  );
});
