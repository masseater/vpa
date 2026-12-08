import { Option, String as Str, Function as Fn } from "effect";

import { dual3 } from "#/dual.ts";

import {
  PRIORITY_KINDS,
  extensionIsOk,
  formatExtensions,
  intersectExtensions,
  subtractExtensions,
} from "./extensions.ts";
import type { Extensions } from "./extensions.ts";
import { Messages, traceMessage } from "./messages.ts";
import { isExternalModuleNameRelative } from "./paths.ts";
import type {
  Features,
  ModuleLookup,
  Resolved,
  ResolutionState,
  ResolverOptions,
  SearchResult,
} from "./resolution-types.ts";
import {
  loadModuleFromSelfNameReference,
  resolvePackageImportWithTrace,
} from "./resolver-exports.ts";
import { loadModuleFromNearestNodeModulesDirectory } from "./resolver-node-modules.ts";
import { loadRelativeModule } from "./resolver-relative.ts";
import { ALL_FEATURES, createOutcome, getConditions } from "./resolver-state.ts";
import type { WorkerRequest } from "./resolver-state.ts";

/**
 * Argument count at which the priority resolver is called data-first rather than curried.
 * @hime5 vite-plus-adopt.resolver-attempt.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** A resolved module together with whether it came from an external package. */
export interface Found {
  readonly resolved: Resolved;
  readonly isExternalLibraryImport: boolean;
}

/**
 * Outcome of a resolution attempt: none when the lookup did not apply, otherwise whether a module
 * was found.
 */
export type FoundResult = Option.Option<Option.Option<Found>>;

/**
 * Length of an extension list with nothing to try.
 * @hime5 vite-plus-adopt.resolver-attempt.empty
 */
const EMPTY = 0;

/**
 * Looks a bare specifier up in the nearest node_modules directories, skipping URL-like specifiers.
 */
const resolveFromNodeModulesWithTrace = (
  lookup: ModuleLookup,
  state: ResolutionState,
): SearchResult => {
  const extensions = formatExtensions(lookup.extensions);
  if (Str.includes(":")(lookup.moduleName)) {
    traceMessage(state, Messages.skippingAbsoluteUri, lookup.moduleName, extensions);
    return Option.none();
  }
  traceMessage(state, Messages.loadingFromNodeModules, lookup.moduleName, extensions);
  return loadModuleFromNearestNodeModulesDirectory({ ...lookup, typesScopeOnly: false }, state);
};

/** Resolves a hash specifier through package imports when the resolution mode supports them. */
const fromPackageImports = (
  lookup: ModuleLookup,
  features: Features,
  state: ResolutionState,
): SearchResult => {
  if (features.imports && Str.startsWith("#")(lookup.moduleName)) {
    return resolvePackageImportWithTrace(lookup, state);
  }
  return Option.none();
};

/** Resolves a package importing itself by name when the resolution mode supports it. */
const fromSelfName = (
  lookup: ModuleLookup,
  features: Features,
  state: ResolutionState,
): SearchResult => {
  if (features.selfName) {
    return loadModuleFromSelfNameReference(lookup, state);
  }
  return Option.none();
};

/** Wraps a resolved module with whether it counts as an external library import. */
const foundAs =
  (isExternalLibraryImport: boolean) =>
  (resolved: Resolved): Found => ({ resolved, isExternalLibraryImport });

/**
 * Resolves a specifier once with given extensions, through imports, self-name and node_modules for
 * bare names or as a relative path.
 */
const tryResolve = (
  extensions: Extensions,
  request: WorkerRequest,
  state: ResolutionState,
): FoundResult => {
  const lookup: ModuleLookup = {
    extensions,
    moduleName: request.moduleName,
    directory: request.containingDirectory,
  };
  if (!isExternalModuleNameRelative(request.moduleName)) {
    const external = Option.map(foundAs(true));
    return fromPackageImports(lookup, request.features, state).pipe(
      Option.orElse(() => fromSelfName(lookup, request.features, state)),
      Option.orElse(() => resolveFromNodeModulesWithTrace(lookup, state)),
      Option.map(external),
    );
  }
  const { resolved, insideNodeModules } = loadRelativeModule(lookup, state);
  return resolved.pipe(Option.map(foundAs(insideNodeModules)), Option.map(Option.some));
};

/** Attempts a resolution only when some extension is left to try. */
const tryNonEmpty = (
  extensions: Extensions,
  request: WorkerRequest,
  state: ResolutionState,
): FoundResult => {
  if (extensions.length === EMPTY) {
    return Option.none();
  }
  return tryResolve(extensions, request, state);
};

/**
 * Resolves a specifier, trying TypeScript and declaration files before JavaScript under Node10 as
 * TypeScript does.
 */
export const resolveWithPriority: {
  (state: ResolutionState): (request: WorkerRequest) => FoundResult;
  (request: WorkerRequest, state: ResolutionState): FoundResult;
} = Fn.dual(DATA_FIRST_ARITY, (request: WorkerRequest, state: ResolutionState): FoundResult => {
  if (request.options.moduleResolution !== "Node10") {
    return tryResolve(request.extensions, request, state);
  }
  return tryNonEmpty(intersectExtensions(request.extensions, PRIORITY_KINDS), request, state).pipe(
    Option.orElse(() =>
      tryNonEmpty(subtractExtensions(request.extensions, PRIORITY_KINDS), request, state),
    ),
  );
});

/**
 * Path of the external typed module a resolution would find, used to explain a failed resolution.
 */
const diagnosticPath = (request: WorkerRequest, state: ResolutionState): Option.Option<string> =>
  tryResolve(intersectExtensions(request.extensions, PRIORITY_KINDS), request, state).pipe(
    Option.flatten,
    Option.filter((found) => found.isExternalLibraryImport),
    Option.map((found) => found.resolved.path),
  );

/** Tells whether a lookup that wanted types resolved to a JavaScript file instead. */
const wantedTypesButGotJs = (request: WorkerRequest, result: Option.Option<Found>): boolean => {
  const wantsTypes =
    request.extensions.includes("TypeScript") || request.extensions.includes("Declaration");
  return Option.exists(
    result,
    (found) => wantsTypes && !extensionIsOk(PRIORITY_KINDS, found.resolved.extension),
  );
};

/**
 * Tells whether a lookup that found JavaScript through import conditions should be tried again
 * ignoring exports to explain the failure.
 */
const shouldRetryWithoutExports = (
  request: WorkerRequest,
  result: Option.Option<Found>,
  state: ResolutionState,
): boolean =>
  Option.exists(result, (found) => found.isExternalLibraryImport) &&
  wantedTypesButGotJs(request, result) &&
  request.features.exports &&
  state.conditions.includes("import");

/**
 * Tells whether a Node10 lookup that failed or found only JavaScript should be tried again under
 * bundler resolution.
 */
const shouldRetryWithBundler = (request: WorkerRequest, result: Option.Option<Found>): boolean =>
  (Option.isNone(result) || wantedTypesButGotJs(request, result)) &&
  request.options.moduleResolution === "Node10";

/** Resolves again under bundler resolution to show where types would have been found. */
const retryWithBundler = (
  request: WorkerRequest,
  state: ResolutionState,
): Option.Option<string> => {
  traceMessage(state, Messages.retryWithBundler);
  const options: ResolverOptions = { ...request.options, moduleResolution: "Bundler" };
  return diagnosticPath(request, {
    ...state,
    options,
    features: ALL_FEATURES,
    conditions: getConditions(options, Option.none()),
    outcome: createOutcome(),
  });
};

/**
 * Finds the path a different resolution setting would reach, so a failed lookup can say what would
 * have worked.
 */
export const resolveAlternateResultWithTrace = dual3(
  (
    request: WorkerRequest,
    result: Option.Option<Found>,
    state: ResolutionState,
  ): Option.Option<string> => {
    if (shouldRetryWithoutExports(request, result, state)) {
      traceMessage(state, Messages.retryWithoutModernFeatures);
      return diagnosticPath(request, {
        ...state,
        features: { ...state.features, exports: false },
        outcome: createOutcome(),
      });
    }
    if (shouldRetryWithBundler(request, result)) {
      return retryWithBundler(request, state);
    }
    return Option.none();
  },
);
