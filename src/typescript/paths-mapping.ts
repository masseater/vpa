import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  pipe,
  String as Str,
  Function as Fn,
} from "effect";

import { tryGetExtensionFromPath } from "./extensions.ts";
import type { Extensions } from "./extensions.ts";
import { Messages, traceMessage } from "./messages.ts";
import { combinePaths, getDirectoryPath, normalizePath } from "./paths.ts";
import type { CandidateRequest, PathAndExtension, ResolutionState } from "./resolution-types.ts";
import { tryFile } from "./resolver-files.ts";

/**
 * Argument count at which the paths loader is called data-first, with the request before the
 * resolution state.
 * @hime5 vite-plus-adopt.paths-mapping.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Function that tries to load a candidate module path and returns what it found. */
export type Loader<Found = PathAndExtension> = (
  request: CandidateRequest,
  state: ResolutionState,
) => Option.Option<Found>;

/**
 * Everything needed to resolve a module name through a paths mapping: the mapping, its base
 * directory and how to load what it points at.
 */
export interface PathsRequest<Found> {
  readonly extensions: Extensions;
  readonly moduleName: string;
  readonly baseDirectory: string;
  readonly paths: Readonly<Record<string, unknown>>;
  readonly loader: Loader<Found>;
  readonly onlyRecordFailures: boolean;
  readonly fromFile: (file: PathAndExtension) => Found;
}

/** Text before and after the single wildcard of a paths key. */
interface Pattern {
  readonly prefix: string;
  readonly suffix: string;
}

/** A paths key read either as literal text or as a wildcard pattern. */
type PatternOrExact =
  | { readonly kind: "exact"; readonly text: string }
  | { readonly kind: "pattern"; readonly pattern: Pattern };

/**
 * Width of the wildcard character skipped when splitting a key into prefix and suffix.
 * @hime5 vite-plus-adopt.paths-mapping.star-length
 */
const STAR_LENGTH = 1;

/**
 * Index where a key's prefix starts, also the length a wildcard capture must exceed to be
 * substituted.
 * @hime5 vite-plus-adopt.paths-mapping.start
 */
const START = 0;

/** Splits a key at its wildcard, rejecting keys that hold a second wildcard. */
const patternAt = (key: string, star: number): Option.Option<PatternOrExact> =>
  Option.liftPredicate(key, (text) => !Str.includes("*", star + STAR_LENGTH)(text)).pipe(
    Option.map((text) => ({
      kind: "pattern",
      pattern: {
        prefix: Str.slice(START, star)(text),
        suffix: Str.slice(star + STAR_LENGTH)(text),
      },
    })),
  );

/** Reads a paths key as exact text when it has no wildcard, or as a pattern otherwise. */
const tryParsePattern = (key: string): Option.Option<PatternOrExact> =>
  Option.match(Str.indexOf("*")(key), {
    onNone: () => Option.some({ kind: "exact", text: key }),
    onSome: (star) => patternAt(key, star),
  });

/** Tells whether a module name starts with a pattern's prefix and ends with its suffix. */
const isPatternMatch = ({ prefix, suffix }: Pattern, candidate: string): boolean =>
  candidate.length >= prefix.length + suffix.length &&
  Str.startsWith(prefix)(candidate) &&
  Str.endsWith(suffix)(candidate);

/**
 * Picks the matching pattern with the longest prefix, the rule TypeScript uses for overlapping
 * paths keys.
 */
const bestPattern = (patterns: readonly Pattern[], candidate: string): Option.Option<Pattern> =>
  Arr.reduce(patterns, Option.none<Pattern>(), (best, pattern) =>
    Option.liftPredicate(
      pattern,
      (current) =>
        isPatternMatch(current, candidate) &&
        Option.match(best, {
          onNone: () => true,
          onSome: (previous) => current.prefix.length > previous.prefix.length,
        }),
    ).pipe(Option.orElse(() => best)),
  );

/** Extracts the wildcard pattern from a parsed key, if it is one. */
const patternOf = (entry: PatternOrExact): Option.Option<Pattern> => {
  if (entry.kind === "pattern") {
    return Option.some(entry.pattern);
  }
  return Option.none();
};

/** The paths key that matched and the text its wildcard captured. */
interface MatchedPattern {
  readonly text: string;
  readonly star: string;
}

/** Records which pattern matched a module name and what its wildcard stands for. */
const matchedBy =
  (candidate: string) =>
  (pattern: Pattern): MatchedPattern => ({
    text: `${pattern.prefix}*${pattern.suffix}`,
    star: Str.slice(pattern.prefix.length, candidate.length - pattern.suffix.length)(candidate),
  });

/** Finds the most specific wildcard key matching a module name. */
const patternMatch = (
  entries: readonly PatternOrExact[],
  candidate: string,
): Option.Option<MatchedPattern> => {
  const patterns = pipe(
    entries,
    Arr.map((entry) => patternOf(entry)),
    Arr.getSomes,
  );
  return Option.map(bestPattern(patterns, candidate), matchedBy(candidate));
};

/** Matches a module name against paths keys, preferring an exact key over any pattern. */
const matchPatternOrExact = (
  entries: readonly PatternOrExact[],
  candidate: string,
): Option.Option<MatchedPattern> =>
  pipe(
    entries,
    Arr.findFirst((entry) => entry.kind === "exact" && entry.text === candidate),
    Option.map((): MatchedPattern => ({ text: candidate, star: "" })),
    Option.orElse(() => patternMatch(entries, candidate)),
  );

/** Reads the string targets listed under a paths key, ignoring anything that is not text. */
const substitutionsOf = (
  paths: Readonly<Record<string, unknown>>,
  key: string,
): readonly string[] =>
  Option.fromNullishOr(paths[key]).pipe(
    Option.filter((value) => Arr.isArray(value)),
    Option.map((values: readonly unknown[]) =>
      pipe(
        values,
        Arr.filter((value): value is string => Predicate.isString(value)),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
  );

/** One target of a matched paths key, together with the match it fills in. */
interface Substitution {
  readonly text: string;
  readonly matched: MatchedPattern;
}

/**
 * Fills a target with the wildcard capture and tries to load the resulting path as a file or
 * module.
 */
const trySubstitution = <Found>(
  { text, matched }: Substitution,
  context: PathsRequest<Found>,
  state: ResolutionState,
): Option.Option<Found> => {
  const path = Option.liftPredicate(matched.star, (star) => star.length > START).pipe(
    Option.match({ onNone: () => text, onSome: (star) => Str.replace("*", star)(text) }),
  );
  const candidate = normalizePath(combinePaths(context.baseDirectory, path));
  traceMessage(state, Messages.tryingSubstitution, text, path);
  return tryGetExtensionFromPath(text).pipe(
    Option.flatMap((extension) =>
      tryFile(candidate, context.onlyRecordFailures, state).pipe(
        Option.map((found) =>
          context.fromFile({ path: found, extension, resolvedUsingTsExtension: false }),
        ),
      ),
    ),
    Option.orElse(() =>
      context.loader(
        {
          extensions: context.extensions,
          candidate,
          onlyRecordFailures:
            context.onlyRecordFailures || !state.host.directoryExists(getDirectoryPath(candidate)),
        },
        state,
      ),
    ),
  );
};

/** Resolves a module name through a paths mapping, returning none when no key matches. */
export const tryLoadModuleUsingPaths: {
  (
    state: ResolutionState,
  ): <Found>(context: PathsRequest<Found>) => Option.Option<Option.Option<Found>>;
  <Found>(
    context: PathsRequest<Found>,
    state: ResolutionState,
  ): Option.Option<Option.Option<Found>>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  <Found>(
    context: PathsRequest<Found>,
    state: ResolutionState,
  ): Option.Option<Option.Option<Found>> => {
    const entries = Arr.getSomes(
      pipe(
        Rec.keys(context.paths),
        Arr.map((key) => tryParsePattern(key)),
      ),
    );
    return matchPatternOrExact(entries, context.moduleName).pipe(
      Option.map((matched) => {
        traceMessage(state, Messages.matchedPattern, context.moduleName, matched.text);
        return pipe(
          substitutionsOf(context.paths, matched.text),
          Arr.findFirst((text) => trySubstitution({ text, matched }, context, state)),
        );
      }),
    );
  },
);
