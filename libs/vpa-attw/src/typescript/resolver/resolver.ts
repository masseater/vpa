import { Option, Array as Arr, pipe, Function as Fn } from "effect";

import { packageIdToString } from "#/typescript/package-json/index.ts";
import { getDirectoryPath, isExternalModuleNameRelative } from "#/typescript/paths/index.ts";
import {
  EMIT_MODULE_KIND,
  EXTENSION_KIND,
  Messages,
  emitTrace,
  extensionsOf,
  formatMessage,
  traceMessage,
} from "#/typescript/resolution/index.ts";
import type {
  Extensions,
  Features,
  NestedResolution,
  ResolutionCacheKey,
  ResolutionMode,
  ResolutionResult,
  ResolutionState,
  ResolvedModule,
  ResolverOptions,
  TraceSink,
} from "#/typescript/resolution/index.ts";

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

/** @hime5 vpa-attw.resolver.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa-attw.resolver.resolve-module-name-request */
export interface ResolveModuleNameRequest {
  readonly moduleName: string;
  readonly containingFile: string;
  readonly options: ResolverOptions;
  readonly mode: Option.Option<ResolutionMode>;
}

/** @hime5 vpa-attw.resolver.directory-request */
export interface DirectoryRequest {
  readonly moduleName: string;
  readonly containingDirectory: string;
  readonly options: ResolverOptions;
  readonly mode: Option.Option<ResolutionMode>;
}

const supportsExportsAndImports = (request: WorkerRequest): boolean =>
  request.options.moduleResolution !== "Node10";

const modeLabel = (features: Features): string => {
  if (features.esmMode) {
    return "ESM";
  }
  return "CJS";
};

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

export const resolveNestedModule: {
  (nested: NestedResolution): (state: ResolutionState) => ResolutionResult;
  (state: ResolutionState, nested: NestedResolution): ResolutionResult;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (state: ResolutionState, nested: NestedResolution): ResolutionResult =>
    nodeModuleNameResolverWorker(nestedRequest(state, nested), nestedContext(state)),
);

const extensionsFor = (options: ResolverOptions): Extensions => {
  if (options.noDtsResolution) {
    return extensionsOf(EXTENSION_KIND.TypeScript, EXTENSION_KIND.JavaScript, EXTENSION_KIND.Json);
  }
  return extensionsOf(
    EXTENSION_KIND.TypeScript,
    EXTENSION_KIND.JavaScript,
    EXTENSION_KIND.Declaration,
    EXTENSION_KIND.Json,
  );
};

const featuresFor = (request: DirectoryRequest): Features => {
  if (request.options.moduleResolution === "Node16") {
    return { ...ALL_FEATURES, esmMode: Option.contains(request.mode, EMIT_MODULE_KIND.ESNext) };
  }
  if (request.options.moduleResolution === "Bundler" || Option.isSome(request.mode)) {
    return ALL_FEATURES;
  }
  return NO_FEATURES;
};

const conditionsFor = (request: DirectoryRequest): Option.Option<readonly string[]> => {
  if (request.options.moduleResolution === "Node16") {
    return Option.none();
  }
  return request.mode.pipe(Option.map((mode) => getConditions(request.options, Option.some(mode))));
};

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

const cacheKeyOf = (request: ResolveModuleNameRequest): ResolutionCacheKey => ({
  name: request.moduleName,
  mode: request.mode,
  directory: getDirectoryPath(request.containingFile),
});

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
