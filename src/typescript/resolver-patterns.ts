import { Array as Arr, Option, String as Str, Function as Fn } from "effect";

import { dual3 } from "#/dual.ts";

import type { ResolutionState } from "./resolution-types.ts";
import type { TargetRequest } from "./resolver-target.ts";

/** @hime5 vite-plus-adopt.resolver-patterns.data-first-arity Argument count at which the pattern key comparator is called data-first rather than curried. */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.resolver-patterns.drop-last-char Negative slice end that drops the trailing asterisk from a pattern key when matching its prefix. */
const NOT_FOUND = -1;

/** @hime5 vite-plus-adopt.resolver-patterns.star-length Width of the wildcard character in an exports or imports pattern key, used when slicing around it. */
const STAR_LENGTH = 1;

/** @hime5 vite-plus-adopt.resolver-patterns.start Index where the part of a pattern before the wildcard begins. */
const START = 0;

/** @hime5 vite-plus-adopt.resolver-patterns.before Comparator result that sorts the left pattern key ahead of the right one. */
const BEFORE = -1;

/** @hime5 vite-plus-adopt.resolver-patterns.after Comparator result that sorts the left pattern key behind the right one. */
const AFTER = 1;

/** @hime5 vite-plus-adopt.resolver-patterns.equal Comparator result meaning two pattern keys tie on a rule, so the next rule decides. */
const EQUAL = 0;

const baseLength = (key: string): number =>
  Option.match(Str.indexOf("*")(key), {
    onNone: () => key.length,
    onSome: (star) => star + STAR_LENGTH,
  });

interface KeyPair {
  readonly left: string;
  readonly right: string;
}

/** @hime5 vite-plus-adopt.resolver-patterns.key-order-rules Node's ordering rules for subpath pattern keys in turn: longer prefix first, then keys without a wildcard after, then before. */
const KEY_ORDER_RULES: readonly ((pair: KeyPair) => Option.Option<number>)[] = [
  ({ left, right }): Option.Option<number> =>
    Option.liftPredicate(Math.sign(baseLength(right) - baseLength(left)), (sign) => sign !== EQUAL),
  ({ left }): Option.Option<number> => Option.liftPredicate(AFTER, () => !Str.includes("*")(left)),
  ({ right }): Option.Option<number> =>
    Option.liftPredicate(BEFORE, () => !Str.includes("*")(right)),
];

export const comparePatternKeys: {
  (right: string): (left: string) => number;
  (left: string, right: string): number;
} = Fn.dual(DATA_FIRST_ARITY, (left: string, right: string): number =>
  Arr.findFirst(KEY_ORDER_RULES, (rule) => rule({ left, right })).pipe(
    Option.getOrElse(() => Math.sign(right.length - left.length)),
  ),
);

export const hasOneAsterisk = (key: string): boolean =>
  Option.exists(Str.indexOf("*")(key), (first) =>
    Option.contains(Str.lastIndexOf("*")(key), first),
  );

const surroundsName = (target: string, star: number, name: string): boolean =>
  Str.startsWith(Str.slice(START, star)(target))(name) &&
  Str.endsWith(Str.slice(star + STAR_LENGTH)(target))(name);

const matchesPatternWithTrailer = (target: string, name: string): boolean =>
  !Str.endsWith("*")(target) &&
  Option.exists(Str.indexOf("*")(target), (star) => surroundsName(target, star, name));

export type Expansion = Option.Option<Omit<TargetRequest, "key">>;

const trailerExpansion = (key: string, name: string, state: ResolutionState): Expansion =>
  Option.liftPredicate(
    key,
    (candidate) => state.features.patternTrailers && matchesPatternWithTrailer(candidate, name),
  ).pipe(
    Option.flatMap((candidate) =>
      Option.map(Str.indexOf("*")(candidate), (star) => {
        const end = name.length - (candidate.length - STAR_LENGTH - star);
        return { subpath: Str.slice(star, end)(name), pattern: true };
      }),
    ),
  );

const starSuffixExpansion = (key: string, name: string): Expansion =>
  Option.liftPredicate(
    { subpath: Str.slice(key.length - STAR_LENGTH)(name), pattern: true },
    () => Str.endsWith("*")(key) && Str.startsWith(Str.slice(START, NOT_FOUND)(key))(name),
  );

const prefixExpansion = (key: string, name: string): Expansion =>
  Option.liftPredicate({ subpath: Str.slice(key.length)(name), pattern: false }, () =>
    Str.startsWith(key)(name),
  );

export const expandedSubpath = dual3(
  (key: string, name: string, state: ResolutionState): Expansion =>
    trailerExpansion(key, name, state).pipe(
      Option.orElse(() => starSuffixExpansion(key, name)),
      Option.orElse(() => prefixExpansion(key, name)),
    ),
);
