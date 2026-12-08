import { Option, Array as Arr, pipe, Function as Fn } from "effect";

import { EXTENSION_KIND, extensionsOf } from "./extensions.ts";
import type { Extensions } from "./extensions.ts";
import { Messages, emitTrace, formatMessage, traceMessage } from "./messages.ts";
import { packageIdToString } from "./package-json.ts";
import { getDirectoryPath, isExternalModuleNameRelative } from "./paths.ts";
import type {
  Features,
  NestedResolution,
  ResolutionCacheKey,
  ResolutionMode,
  ResolutionResult,
  ResolutionState,
  ResolvedModule,
  ResolverOptions,
  TraceSink,
} from "./resolution-types.ts";
import { resolveAlternateResultWithTrace, resolveWithPriority } from "./resolver-attempt.ts";
import type { Found } from "./resolver-attempt.ts";
import {
  ALL_FEATURES,
  NO_FEATURES,
  createState,
  getConditions,
  nestedContext,
  nestedRequest,
  workerMode,
} from "./resolver-state.ts";
import type { WorkerContext, WorkerRequest } from "./resolver-state.ts";

/**
 * Argument count at which the resolver entry points are called with the request first rather than
 * curried.
 * @hime5 vite-plus-adopt.resolver.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** An import to resolve: specifier, importing file, options and resolution mode. */
export interface ResolveModuleNameRequest {
  readonly moduleName: string;
  readonly containingFile: string;
  readonly options: ResolverOptions;
  readonly mode: Option.Option<ResolutionMode>;
}

/** An import to resolve from a directory rather than from a file. */
export interface DirectoryRequest {
  readonly moduleName: string;
  readonly containingDirectory: string;
  readonly options: ResolverOptions;
  readonly mode: Option.Option<ResolutionMode>;
}

/** Tells whether the resolution mode honors package exports and imports, which Node10 does not. */
const supportsExportsAndImports = (request: WorkerRequest): boolean =>
  request.options.moduleResolution !== "Node10";

/** Says whether resolution runs in ESM or CJS mode, for the trace. */
const modeLabel = (features: Features): string => {
  if (features.esmMode) {
    return "ESM";
  }
  return "CJS";
};

/** Records in the trace which mode and conditions resolution uses, when exports apply. */
const announceMode = (request: WorkerRequest, state: ResolutionState): void => {
  if (!supportsExportsAndImports(request)) {
    return;
  }
  traceMessage(
    state,
    Messages.resolvingInMode,
    modeLabel(request.features),
    pipe(
      state.conditions,
      Arr.map((condition) => `'${condition}'`),
      Arr.join(", "),
    ),
  );
};

/** Turns what was found, plus any alternate result, into a resolution result. */
const toResolutionResult = (
  found: Option.Option<Found>,
  alternateResult: Option.Option<string>,
): ResolutionResult => ({
  resolvedModule: found.pipe(
    Option.map(({ resolved, isExternalLibraryImport }): ResolvedModule => ({
      resolvedFileName: resolved.path,
      originalPath: resolved.originalPath,
      extension: resolved.extension,
      isExternalLibraryImport,
      packageId: resolved.packageId,
      resolvedUsingTsExtension: resolved.resolvedUsingTsExtension,
    })),
  ),
  alternateResult,
});

/** Looks for a result the other mode would find for a package import, used to explain failures. */
const alternateResultOf = (
  request: WorkerRequest,
  result: Option.Option<Found>,
  state: ResolutionState,
): Option.Option<string> => {
  if (
    !state.outcome.resolvedPackageDirectory() ||
    isExternalModuleNameRelative(request.moduleName)
  ) {
    return Option.none();
  }
  return resolveAlternateResultWithTrace(request, result, state);
};

/**
 * Core of node-style resolution: builds the state, tries each extension group and prefers a cached
 * outcome.
 */
const nodeModuleNameResolverWorker = (
  request: WorkerRequest,
  context: WorkerContext,
): ResolutionResult => {
  const conditions = request.conditions.pipe(
    Option.getOrElse(() => getConditions(request.options, workerMode(request))),
  );
  const state: ResolutionState = {
    ...createState(request, context, conditions),
    resolveNested: (current, nested) =>
      nodeModuleNameResolverWorker(nestedRequest(current, nested), nestedContext(current)),
  };
  announceMode(request, state);
  const result = Option.flatten(resolveWithPriority(request, state));
  const alternateResult = alternateResultOf(request, result, state);
  return state.outcome
    .resultFromCache()
    .pipe(Option.getOrElse(() => toResolutionResult(result, alternateResult)));
};

/** Resolves a module from inside another resolution, such as a self reference within a package. */
export const resolveNestedModule: {
  (nested: NestedResolution): (state: ResolutionState) => ResolutionResult;
  (state: ResolutionState, nested: NestedResolution): ResolutionResult;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (state: ResolutionState, nested: NestedResolution): ResolutionResult =>
    nodeModuleNameResolverWorker(nestedRequest(state, nested), nestedContext(state)),
);

/** File kinds to look for, leaving out declaration files when they are not wanted. */
const extensionsFor = (options: ResolverOptions): Extensions => {
  if (options.noDtsResolution) {
    return extensionsOf(EXTENSION_KIND.TypeScript, "JavaScript", "Json");
  }
  return extensionsOf(EXTENSION_KIND.TypeScript, "JavaScript", "Declaration", "Json");
};

/** Which package.json features apply in a directory, by resolution kind and import mode. */
const featuresFor = (request: DirectoryRequest): Features => {
  if (request.options.moduleResolution === "Node16") {
    return { ...ALL_FEATURES, esmMode: Option.contains(request.mode, "ESNext") };
  }
  if (request.options.moduleResolution === "Bundler" || Option.isSome(request.mode)) {
    return ALL_FEATURES;
  }
  return NO_FEATURES;
};

/** Export conditions to match, when they come from the import mode rather than defaults. */
const conditionsFor = (request: DirectoryRequest): Option.Option<readonly string[]> => {
  if (request.options.moduleResolution === "Node16") {
    return Option.none();
  }
  return request.mode.pipe(Option.map((mode) => getConditions(request.options, Option.some(mode))));
};

/** Resolves an import from a directory with the features and extensions its options imply. */
export const resolveInDirectory: {
  (context: WorkerContext): (request: DirectoryRequest) => ResolutionResult;
  (request: DirectoryRequest, context: WorkerContext): ResolutionResult;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: DirectoryRequest, context: WorkerContext): ResolutionResult =>
    nodeModuleNameResolverWorker(
      {
        features: featuresFor(request),
        moduleName: request.moduleName,
        containingDirectory: request.containingDirectory,
        options: request.options,
        extensions: extensionsFor(request.options),
        conditions: conditionsFor(request),
      },
      context,
    ),
);

/** Cache key for an import: its name, mode and the importing file's directory. */
const cacheKeyOf = (request: ResolveModuleNameRequest): ResolutionCacheKey => ({
  name: request.moduleName,
  mode: request.mode,
  directory: getDirectoryPath(request.containingFile),
});

/**
 * Resolves an import that is not cached and stores the result for its directory and, for bare
 * specifiers, its ancestors.
 */
const resolveUncached = (
  request: ResolveModuleNameRequest,
  context: WorkerContext,
): ResolutionResult => {
  const key = cacheKeyOf(request);
  traceMessage(context, Messages.explicitResolutionKind, request.options.moduleResolution);
  const result = resolveInDirectory({ ...request, containingDirectory: key.directory }, context);
  for (const cache of Option.toArray(context.cache)) {
    cache.setForDirectory(key, result);
    if (!isExternalModuleNameRelative(request.moduleName)) {
      cache.setForNonRelative(key, result);
    }
  }
  return result;
};

/** Trace line saying where a module was resolved, with its package id when known. */
const resolvedMessage = (moduleName: string, module: ResolvedModule): string =>
  module.packageId.pipe(
    Option.match({
      onNone: () => formatMessage(Messages.moduleResolved, moduleName, module.resolvedFileName),
      onSome: (packageId) =>
        formatMessage(
          Messages.moduleResolvedWithPackageId,
          moduleName,
          module.resolvedFileName,
          packageIdToString(packageId),
        ),
    }),
  );

/** Records in the trace whether and where a module resolved. */
const traceOutcome = (
  moduleName: string,
  result: ResolutionResult,
  trace: Option.Option<TraceSink>,
): void => {
  const message = result.resolvedModule.pipe(
    Option.match({
      onNone: () => formatMessage(Messages.moduleNotResolved, moduleName),
      onSome: (module) => resolvedMessage(moduleName, module),
    }),
  );
  emitTrace(trace, message);
};

/** Returns a cached result for the import's directory and notes the cache hit in the trace. */
const reuseCachedWithTrace = (
  request: ResolveModuleNameRequest,
  context: WorkerContext,
): Option.Option<ResolutionResult> => {
  const key = cacheKeyOf(request);
  return context.cache.pipe(
    Option.flatMap((cache) => cache.getFromDirectory(key)),
    Option.map((cached) => {
      traceMessage(context, Messages.resolutionFoundInCache, request.moduleName, key.directory);
      return cached;
    }),
  );
};

/** Resolves an import the way TypeScript does, using the cache and tracing each step. */
export const resolveModuleName: {
  (context: WorkerContext): (request: ResolveModuleNameRequest) => ResolutionResult;
  (request: ResolveModuleNameRequest, context: WorkerContext): ResolutionResult;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: ResolveModuleNameRequest, context: WorkerContext): ResolutionResult => {
    traceMessage(context, Messages.resolvingModule, request.moduleName, request.containingFile);
    const result = reuseCachedWithTrace(request, context).pipe(
      Option.getOrElse(() => resolveUncached(request, context)),
    );
    traceOutcome(request.moduleName, result, context.trace);
    return result;
  },
);
