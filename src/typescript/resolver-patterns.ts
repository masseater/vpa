import { Array as Arr, Option, String as Str, Function as Fn } from "effect";

import { dual3 } from "#/dual.ts";

import type { ResolutionState } from "./resolution-types.ts";
import type { TargetRequest } from "./resolver-target.ts";

/**
 * Argument count at which the pattern key comparator is called data-first rather than curried.
 * @hime5 vite-plus-adopt.resolver-patterns.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Negative slice end that drops the trailing asterisk from a pattern key when matching its prefix.
 * @hime5 vite-plus-adopt.resolver-patterns.drop-last-char
 */
const NOT_FOUND = -1;

/**
 * Width of the wildcard character in an exports or imports pattern key, used when slicing around
 * it.
 * @hime5 vite-plus-adopt.resolver-patterns.star-length
 */
const STAR_LENGTH = 1;

/**
 * Index where the part of a pattern before the wildcard begins.
 * @hime5 vite-plus-adopt.resolver-patterns.start
 */
const START = 0;

/**
 * Comparator result that sorts the left pattern key ahead of the right one.
 * @hime5 vite-plus-adopt.resolver-patterns.before
 */
const BEFORE = -1;

/**
 * Comparator result that sorts the left pattern key behind the right one.
 * @hime5 vite-plus-adopt.resolver-patterns.after
 */
const AFTER = 1;

/**
 * Comparator result meaning two pattern keys tie on a rule, so the next rule decides.
 * @hime5 vite-plus-adopt.resolver-patterns.equal
 */
const EQUAL = 0;

/**
 * Length of a pattern key up to and including its wildcard, or the whole key when it has none,
 * which Node uses to rank subpath patterns.
 */
const baseLength = (key: string): number =>
  Option.match(Str.indexOf("*")(key), {
    onNone: () => key.length,
    onSome: (star) => star + STAR_LENGTH,
  });

/** Two package.json exports or imports keys being ordered against each other. */
interface KeyPair {
  readonly left: string;
  readonly right: string;
}

/**
 * Node's ordering rules for subpath pattern keys in turn: longer prefix first, then keys without a
 * wildcard after, then before.
 * @hime5 vite-plus-adopt.resolver-patterns.key-order-rules
 */
const KEY_ORDER_RULES: readonly ((pair: KeyPair) => Option.Option<number>)[] = [
  ({ left, right }): Option.Option<number> =>
    Option.liftPredicate(Math.sign(baseLength(right) - baseLength(left)), (sign) => sign !== EQUAL),
  ({ left }): Option.Option<number> => Option.liftPredicate(AFTER, () => !Str.includes("*")(left)),
  ({ right }): Option.Option<number> =>
    Option.liftPredicate(BEFORE, () => !Str.includes("*")(right)),
];

/**
 * Orders exports or imports keys so the most specific pattern is tried first, falling back to the
 * longer key.
 */
export const comparePatternKeys: {
  (right: string): (left: string) => number;
  (left: string, right: string): number;
} = Fn.dual(DATA_FIRST_ARITY, (left: string, right: string): number =>
  Arr.findFirst(KEY_ORDER_RULES, (rule) => rule({ left, right })).pipe(
    Option.getOrElse(() => Math.sign(right.length - left.length)),
  ),
);

/**
 * Tells whether a subpath key contains exactly one wildcard, the only shape Node accepts as a
 * pattern.
 */
export const hasOneAsterisk = (key: string): boolean =>
  Option.exists(Str.indexOf("*")(key), (first) =>
    Option.contains(Str.lastIndexOf("*")(key), first),
  );

/**
 * Tells whether a module name starts with the text before the wildcard and ends with the text after
 * it.
 */
const surroundsName = (target: string, star: number, name: string): boolean =>
  Str.startsWith(Str.slice(START, star)(target))(name) &&
  Str.endsWith(Str.slice(star + STAR_LENGTH)(target))(name);

/**
 * Tells whether a module name matches a key whose wildcard has text after it, a pattern trailer.
 */
const matchesPatternWithTrailer = (target: string, name: string): boolean =>
  !Str.endsWith("*")(target) &&
  Option.exists(Str.indexOf("*")(target), (star) => surroundsName(target, star, name));

/**
 * The subpath a matched key leaves over and whether it came from a wildcard, or none when the key
 * does not match.
 */
export type Expansion = Option.Option<Omit<TargetRequest, "key">>;

/**
 * Matches a module name against a key with text after its wildcard, when the resolver supports
 * pattern trailers.
 */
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

/**
 * Matches a module name against a key ending in a wildcard, taking the rest of the name as the
 * subpath.
 */
const starSuffixExpansion = (key: string, name: string): Expansion =>
  Option.liftPredicate(
    { subpath: Str.slice(key.length - STAR_LENGTH)(name), pattern: true },
    () => Str.endsWith("*")(key) && Str.startsWith(Str.slice(START, NOT_FOUND)(key))(name),
  );

/**
 * Matches a module name against a folder-style key, taking whatever follows the key as the subpath.
 */
const prefixExpansion = (key: string, name: string): Expansion =>
  Option.liftPredicate({ subpath: Str.slice(key.length)(name), pattern: false }, () =>
    Str.startsWith(key)(name),
  );

/**
 * Finds the subpath a module name yields under an exports or imports key, trying trailer patterns,
 * trailing wildcards and then plain prefixes.
 */
export const expandedSubpath = dual3(
  (key: string, name: string, state: ResolutionState): Expansion =>
    trailerExpansion(key, name, state).pipe(
      Option.orElse(() => starSuffixExpansion(key, name)),
      Option.orElse(() => prefixExpansion(key, name)),
    ),
);
