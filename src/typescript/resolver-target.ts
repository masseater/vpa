import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import semver from "semver";

import { dual3 } from "#/dual.ts";

import type { Extensions } from "./extensions.ts";
import { Messages, traceMessage } from "./messages.ts";
import { withPackageId } from "./package-json.ts";
import {
  combinePaths,
  getNormalizedAbsolutePath,
  getPathComponents,
  pathIsRelative,
} from "./paths.ts";
import type {
  PackageJsonInfo,
  Resolved,
  ResolutionState,
  SearchResult,
} from "./resolution-types.ts";
import { loadFileNameFromPackageJsonField } from "./resolver-files.ts";
import { RESOLUTION_VERSION } from "./types-versions.ts";

/**
 * What a package.json exports or imports lookup is for: the extensions sought, the requested
 * module, the package scope and which field is read.
 */
export interface TargetContext {
  readonly extensions: Extensions;
  readonly moduleName: string;
  readonly scope: PackageJsonInfo;
  readonly isImports: boolean;
}

/**
 * The matched key of an exports or imports map and the subpath it left over, with whether the key
 * was a wildcard pattern.
 */
export interface TargetRequest {
  readonly subpath: string;
  readonly pattern: boolean;
  readonly key: string;
}

/** A lookup context together with the matched key, passed to every target loader. */
export interface TargetSite {
  readonly context: TargetContext;
  readonly request: TargetRequest;
}

/** Resolves one value of an exports or imports map, whatever its shape, to a search result. */
type TargetLoader = (target: unknown, site: TargetSite, state: ResolutionState) => SearchResult;

/**
 * Path segments a package target or subpath may not contain, since they would escape or reach into
 * dependencies.
 * @hime5 vite-plus-adopt.resolver-target.forbidden-segments
 */
const FORBIDDEN_SEGMENTS: ReadonlySet<string> = new Set(["..", ".", "node_modules"]);

/**
 * Prefix of a condition such as types@>=5.0 that applies only to TypeScript versions in a range.
 * @hime5 vite-plus-adopt.resolver-target.versioned-types-prefix
 */
const VERSIONED_TYPES_PREFIX = "types@";

/**
 * Semver options that let prerelease compiler versions satisfy a versioned types condition.
 * @hime5 vite-plus-adopt.resolver-target.range-options
 */
const RANGE_OPTIONS = { includePrerelease: true } as const;

/**
 * Index past the leading segment of a target path, used to skip the root or the dot of a relative
 * target.
 * @hime5 vite-plus-adopt.resolver-target.first-segment
 */
const FIRST_SEGMENT = 1;

/**
 * Length of an empty subpath or an empty target array.
 * @hime5 vite-plus-adopt.resolver-target.empty
 */
const EMPTY = 0;

/**
 * Search result saying a target resolved to nothing, so the search goes on.
 * @hime5 vite-plus-adopt.resolver-target.not-found
 */
export const notFound: SearchResult = Option.none();

/** Wraps a resolution, if any, as a result that ends the search. */
const asSearchResult = (resolved: Option.Option<Resolved>): SearchResult =>
  resolved.pipe(Option.map((value) => Option.some(value)));

/** Traces that a package.json target is invalid for the module and reports nothing found. */
const invalidTarget = ({ context }: TargetSite, state: ResolutionState): SearchResult => {
  traceMessage(
    state,
    Messages.packageJsonInvalidTarget,
    context.scope.packageDirectory,
    context.moduleName,
  );
  return notFound;
};

/** Name of the package.json field being resolved, used in trace messages. */
const fieldName = (context: TargetContext): string => {
  if (context.isImports) {
    return "imports";
  }
  return "exports";
};

/**
 * Builds the path a target points to by putting the subpath in place of the wildcard, or appending
 * it for a folder key.
 */
const substitute = (target: string, request: TargetRequest): string => {
  if (request.pattern) {
    return Str.replaceAll("*", request.subpath)(target);
  }
  return `${target}${request.subpath}`;
};

/** Tells whether a path contains a segment that a package target may not use. */
const hasForbiddenSegment = (parts: readonly string[]): boolean =>
  pipe(
    parts,
    Arr.some((part) => FORBIDDEN_SEGMENTS.has(part)),
  );

/**
 * Resolves an imports target that names a bare package by resolving it again from the package
 * directory.
 */
const resolveImportToPackage = (
  target: string,
  { context, request }: TargetSite,
  state: ResolutionState,
): SearchResult => {
  const combinedLookup = substitute(target, request);
  const containingDirectory = `${context.scope.packageDirectory}/`;
  traceMessage(state, Messages.usingSubpath, "imports", request.key, combinedLookup);
  traceMessage(state, Messages.resolvingModule, combinedLookup, containingDirectory);
  const result = state.resolveNested(state, {
    moduleName: combinedLookup,
    containingDirectory,
    extensions: context.extensions,
  });
  return asSearchResult(
    result.resolvedModule.pipe(
      Option.map((module) => ({
        path: module.resolvedFileName,
        extension: module.extension,
        packageId: module.packageId,
        originalPath: module.originalPath,
        resolvedUsingTsExtension: module.resolvedUsingTsExtension,
      })),
    ),
  );
};

/** Tells whether an imports target names another package rather than a path. */
const isPackageImportTarget = (target: string, context: TargetContext): boolean =>
  context.isImports && !Str.startsWith("../")(target) && !Str.startsWith("/")(target);

/** Splits a target path into segments, dropping the leading dot segment of a relative path. */
const targetParts = (target: string): readonly string[] => {
  const parts = getPathComponents(target);
  if (pathIsRelative(target)) {
    return parts.slice(FIRST_SEGMENT);
  }
  return parts;
};

/**
 * Resolves a target relative to the package directory after rejecting forbidden segments, tracing
 * the subpath it uses.
 */
const resolveRelativeTargetWithTrace = (
  target: string,
  site: TargetSite,
  state: ResolutionState,
): SearchResult => {
  const { context, request } = site;
  if (
    hasForbiddenSegment(targetParts(target).slice(FIRST_SEGMENT)) ||
    hasForbiddenSegment(getPathComponents(request.subpath))
  ) {
    return invalidTarget(site, state);
  }
  traceMessage(
    state,
    Messages.usingSubpath,
    fieldName(context),
    request.key,
    substitute(target, request),
  );
  const candidate = getNormalizedAbsolutePath(
    substitute(combinePaths(context.scope.packageDirectory, target), request),
    "/",
  );
  const loaded = loadFileNameFromPackageJsonField(
    { extensions: context.extensions, candidate, onlyRecordFailures: false },
    state,
  );
  return Option.some(context.scope).pipe(withPackageId(loaded, state), asSearchResult);
};

/** Resolves a string value of an exports or imports map. */
type StringTargetLoader = (
  target: string,
  site: TargetSite,
  state: ResolutionState,
) => SearchResult;

/**
 * Which loader handles a string target: relative paths for both fields, bare packages only for
 * imports.
 * @hime5 vite-plus-adopt.resolver-target.string-target-loaders
 */
const STRING_TARGET_LOADERS: readonly (readonly [
  (target: string, context: TargetContext) => boolean,
  StringTargetLoader,
])[] = [
  [(target): boolean => Str.startsWith("./")(target), resolveRelativeTargetWithTrace],
  [isPackageImportTarget, resolveImportToPackage],
];

/**
 * Tells whether a folder key maps to a target without the trailing slash a subpath needs, which
 * makes it invalid.
 */
const isMissingTrailingSlash = (target: string, request: TargetRequest): boolean =>
  !request.pattern && request.subpath.length > EMPTY && !Str.endsWith("/")(target);

/** Resolves a string target with the loader that fits its shape, or reports it invalid. */
const loadStringTarget: StringTargetLoader = (target, site, state) => {
  if (isMissingTrailingSlash(target, site.request)) {
    return invalidTarget(site, state);
  }
  return Arr.findFirst(STRING_TARGET_LOADERS, ([applies]) => applies(target, site.context)).pipe(
    Option.match({
      onNone: () => invalidTarget(site, state),
      onSome: ([, load]) => load(target, site, state),
    }),
  );
};

/**
 * Tells whether a condition such as types@range applies, being a valid range that the resolver's
 * compiler version satisfies while types is requested.
 */
const isApplicableVersionedTypesKey = (conditions: readonly string[], key: string): boolean => {
  const range = Str.slice(VERSIONED_TYPES_PREFIX.length)(key);
  return (
    conditions.includes("types") &&
    Str.startsWith(VERSIONED_TYPES_PREFIX)(key) &&
    Predicate.isNotNull(semver.validRange(range, RANGE_OPTIONS)) &&
    semver.satisfies(RESOLUTION_VERSION, range, RANGE_OPTIONS)
  );
};

/**
 * Tells whether a conditional exports key applies to the current resolution: default, an active
 * condition or a matching versioned types key.
 */
const conditionMatches = (condition: string, state: ResolutionState): boolean =>
  condition === "default" ||
  state.conditions.includes(condition) ||
  isApplicableVersionedTypesKey(state.conditions, condition);

/**
 * Tries one key of a conditional target, tracing whether it matched and whether its value resolved.
 */
const tryCondition =
  (loadTarget: TargetLoader, target: Readonly<Record<string, unknown>>) =>
  (condition: string, site: TargetSite, state: ResolutionState): SearchResult => {
    if (!conditionMatches(condition, state)) {
      traceMessage(state, Messages.sawNonMatchingCondition, condition);
      return Option.none();
    }
    traceMessage(state, Messages.matchedCondition, fieldName(site.context), condition);
    const result = loadTarget(target[condition], site, state);
    if (Option.isSome(result)) {
      traceMessage(state, Messages.resolvedUnderCondition, condition);
      return result;
    }
    traceMessage(state, Messages.failedUnderCondition, condition);
    return result;
  };

/**
 * Resolves a conditional target by trying its keys in order until one resolves, tracing entry and
 * exit.
 */
const resolveConditionsWithTrace =
  (loadTarget: TargetLoader) =>
  (
    target: Readonly<Record<string, unknown>>,
    site: TargetSite,
    state: ResolutionState,
  ): SearchResult => {
    traceMessage(state, Messages.enteringConditionalExports);
    const attempt = tryCondition(loadTarget, target);
    const result = Arr.findFirst(Rec.keys(target), (condition) => attempt(condition, site, state));
    traceMessage(state, Messages.exitingConditionalExports);
    return result;
  };

/**
 * Resolves a fallback array target to its first element that resolves, treating an empty or failing
 * array as invalid.
 */
const loadArrayTarget =
  (loadTarget: TargetLoader) =>
  (target: readonly unknown[], site: TargetSite, state: ResolutionState): SearchResult => {
    if (target.length === EMPTY) {
      return invalidTarget(site, state);
    }
    return Arr.findFirst(target, (element) => loadTarget(element, site, state)).pipe(
      Option.orElse(() => invalidTarget(site, state)),
    );
  };

/** Traces that the package explicitly maps the module to null and reports nothing found. */
const nullTarget = ({ context }: TargetSite, state: ResolutionState): SearchResult => {
  traceMessage(
    state,
    Messages.packageJsonMapsToNull,
    context.scope.packageDirectory,
    context.moduleName,
  );
  return notFound;
};

/**
 * Handles a non-string, non-object target: null blocks the subpath and anything else is invalid.
 */
const loadScalarTarget = (
  target: unknown,
  site: TargetSite,
  state: ResolutionState,
): SearchResult => {
  if (Predicate.isNull(target)) {
    return nullTarget(site, state);
  }
  return invalidTarget(site, state);
};

/**
 * Resolves an array or conditions object target, or a scalar, delegating nested values back to the
 * target loader.
 */
const loadStructuredTarget =
  (loadTarget: TargetLoader): TargetLoader =>
  (target, site, state) => {
    if (Arr.isArray(target)) {
      return loadArrayTarget(loadTarget)(target, site, state);
    }
    if (Predicate.isObject(target)) {
      return resolveConditionsWithTrace(loadTarget)(target, site, state);
    }
    return loadScalarTarget(target, site, state);
  };

/**
 * Resolves a value of a package.json exports or imports map to a file, following Node's target
 * rules.
 */
export const loadTarget = dual3(
  (target: unknown, site: TargetSite, state: ResolutionState): SearchResult => {
    if (Predicate.isString(target)) {
      return loadStringTarget(target, site, state);
    }
    return loadStructuredTarget(loadTarget)(target, site, state);
  },
);
