import { MutableRef, Option, Array as Arr, pipe, Function as Fn } from "effect";

import { dual3 } from "#/dual.ts";

import type { Extensions } from "./extensions.ts";
import {
  combinePaths,
  ensureTrailingDirectorySeparator,
  getPathComponents,
  normalizePath,
} from "./paths.ts";
import type {
  Features,
  ModuleResolutionCache,
  NestedResolution,
  Outcome,
  ResolutionMode,
  ResolutionResult,
  ResolutionState,
  ResolverHost,
  ResolverOptions,
  TraceSink,
} from "./resolution-types.ts";

/**
 * Argument count at which the dual resolver helpers are called data first rather than curried.
 * @hime5 vite-plus-adopt.resolver-state.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Everything one module lookup is asked for: the specifier, where it is imported from, the options,
 * extensions and conditions.
 */
export interface WorkerRequest {
  readonly features: Features;
  readonly moduleName: string;
  readonly containingDirectory: string;
  readonly options: ResolverOptions;
  readonly extensions: Extensions;
  readonly conditions: Option.Option<readonly string[]>;
}

/** Host, trace sink and cache that a module lookup shares with the lookups nested in it. */
export interface WorkerContext {
  readonly host: ResolverHost;
  readonly trace: Option.Option<TraceSink>;
  readonly cache: Option.Option<ModuleResolutionCache>;
}

/** An export condition paired with the test deciding whether the compiler options turn it on. */
type OptionalCondition = readonly [string, (options: ResolverOptions) => boolean];

/**
 * Index of the final path component, used to see whether a specifier ends in a dot segment.
 * @hime5 vite-plus-adopt.resolver-state.last-component
 */
const LAST = -1;

/**
 * Resolution features of classic node10 lookups, without package exports, imports or self names.
 * @hime5 vite-plus-adopt.resolver-state.no-features
 */
export const NO_FEATURES: Features = {
  imports: false,
  selfName: false,
  exports: false,
  patternTrailers: false,
  esmMode: false,
};

/**
 * Resolution features of modern lookups that honor exports, imports, self names and pattern
 * trailers.
 * @hime5 vite-plus-adopt.resolver-state.all-features
 */
export const ALL_FEATURES: Features = {
  imports: true,
  selfName: true,
  exports: true,
  patternTrailers: true,
  esmMode: false,
};

/**
 * Export conditions added only under certain options: types unless declaration lookup is off, and
 * node outside bundler mode.
 * @hime5 vite-plus-adopt.resolver-state.optional-conditions
 */
const OPTIONAL_CONDITIONS: readonly OptionalCondition[] = [
  ["types", (options): boolean => !options.noDtsResolution],
  ["node", (options): boolean => options.moduleResolution !== "Bundler"],
];

/**
 * Starts a mutable record of whether a lookup found a package folder and which cached result it
 * reused.
 */
export const createOutcome = (): Outcome => {
  const packageDirectory = MutableRef.make(false);
  const cached = MutableRef.make(Option.none<ResolutionResult>());
  return {
    markResolvedPackageDirectory: (): void => {
      MutableRef.set(packageDirectory, true);
    },
    resolvedPackageDirectory: () => MutableRef.get(packageDirectory),
    rememberResultFromCache: (result): void => {
      MutableRef.set(cached, Option.some(result));
    },
    resultFromCache: () => MutableRef.get(cached),
  };
};

/** Picks the import or require export condition for the module system in use. */
const moduleCondition = (esm: boolean): string => {
  if (esm) {
    return "import";
  }
  return "require";
};

/** Tells whether the lookup ignores export conditions, as node10 resolution without a mode does. */
const isUnconditional = (options: ResolverOptions, mode: Option.Option<ResolutionMode>): boolean =>
  Option.isNone(mode) && options.moduleResolution === "Node10";

/**
 * Decides whether the import condition applies, from the explicit mode or else bundler resolution.
 */
const usesImportCondition = (
  options: ResolverOptions,
  mode: Option.Option<ResolutionMode>,
): boolean =>
  mode.pipe(
    Option.map((kind) => kind === "ESNext"),
    Option.getOrElse(() => options.moduleResolution === "Bundler"),
  );

/**
 * Lists the export conditions TypeScript matches package exports against for the given options and
 * mode.
 */
export const getConditions: {
  (mode: Option.Option<ResolutionMode>): (options: ResolverOptions) => readonly string[];
  (options: ResolverOptions, mode: Option.Option<ResolutionMode>): readonly string[];
} = Fn.dual(
  DATA_FIRST_ARITY,
  (options: ResolverOptions, mode: Option.Option<ResolutionMode>): readonly string[] => {
    if (isUnconditional(options, mode)) {
      return [];
    }
    const optional = pipe(
      OPTIONAL_CONDITIONS,
      Arr.filter(([, applies]) => applies(options)),
      Arr.map(([name]) => name),
    );
    return [moduleCondition(usesImportCondition(options, mode)), ...optional];
  },
);

/**
 * Joins a specifier to its folder the way CommonJS does, keeping a trailing slash for dot segments.
 */
export const normalizePathForCJSResolution: {
  (
    moduleName: string,
  ): (containingDirectory: string) => { readonly path: string; readonly parts: readonly string[] };
  (
    containingDirectory: string,
    moduleName: string,
  ): { readonly path: string; readonly parts: readonly string[] };
} = Fn.dual(
  DATA_FIRST_ARITY,
  (
    containingDirectory: string,
    moduleName: string,
  ): { readonly path: string; readonly parts: readonly string[] } => {
    const combined = combinePaths(containingDirectory, moduleName);
    const parts = getPathComponents(combined);
    const last = parts.at(LAST) ?? "";
    const normalized = normalizePath(combined);
    if (last === "." || last === "..") {
      return { path: ensureTrailingDirectorySeparator(normalized), parts };
    }
    return { path: normalized, parts };
  },
);

/** Derives the module system a node16 lookup runs in, and none for other resolution modes. */
export const workerMode = (request: WorkerRequest): Option.Option<ResolutionMode> => {
  if (request.options.moduleResolution !== "Node16") {
    return Option.none();
  }
  if (request.features.esmMode) {
    return Option.some("ESNext");
  }
  return Option.some("CommonJS");
};

/**
 * Builds the request for a lookup started from inside another, carrying over its options and
 * conditions.
 */
export const nestedRequest: {
  (nested: NestedResolution): (state: ResolutionState) => WorkerRequest;
  (state: ResolutionState, nested: NestedResolution): WorkerRequest;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (state: ResolutionState, nested: NestedResolution): WorkerRequest => ({
    features: state.features,
    moduleName: nested.moduleName,
    containingDirectory: nested.containingDirectory,
    options: state.options,
    extensions: nested.extensions,
    conditions: Option.some(state.conditions),
  }),
);

/** Takes the shared host, trace and cache out of a running lookup for a nested one. */
export const nestedContext = (state: ResolutionState): WorkerContext => ({
  host: state.host,
  trace: state.trace,
  cache: state.cache,
});

/**
 * Assembles the state a module lookup reads and records into, from its request, context and
 * conditions.
 */
export const createState = dual3(
  (
    request: WorkerRequest,
    context: WorkerContext,
    conditions: readonly string[],
  ): Omit<ResolutionState, "resolveNested"> => ({
    host: context.host,
    trace: context.trace,
    options: request.options,
    cache: context.cache,
    packageJsonCache: context.cache.pipe(Option.map((cache) => cache.packageJson)),
    features: request.features,
    conditions,
    candidateIsFromPackageJsonField: false,
    outcome: createOutcome(),
  }),
);
