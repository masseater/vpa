import { Option, Array as Arr, pipe, Function as Fn } from "effect";

import {
  EXTENSION_KIND,
  PRIORITY_KINDS,
  extensionsOf,
  formatExtensions,
  intersectExtensions,
  subtractExtensions,
} from "./extensions.ts";
import { Messages, traceMessage } from "./messages.ts";
import { resolvePackageJsonInfo } from "./package-json.ts";
import { mangleScopedPackageNameWithTrace, parsePackageName } from "./package-names.ts";
import {
  combinePaths,
  forEachAncestorDirectory,
  getBaseFileName,
  normalizePath,
  normalizeSlashes,
} from "./paths.ts";
import type {
  ModuleLookup,
  ResolutionMode,
  ResolutionState,
  Resolved,
  SearchResult,
} from "./resolution-types.ts";
import type { PackageLocation, SpecificRequest } from "./resolver-package-loader.ts";
import { loadSubpath, resolveInPackage } from "./resolver-package.ts";
import { directoryMissing } from "./resolver-relative.ts";

/**
 * Argument count at which the dual node_modules lookup is called data-first.
 * @hime5 vite-plus-adopt.resolver-node-modules.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Module lookup through node_modules folders, optionally limited to the @types scope. */
export interface NodeModulesSearch extends ModuleLookup {
  readonly typesScopeOnly: boolean;
}

/** One node_modules folder being searched for a module, and whether it exists on disk. */
interface NodeModulesFolder {
  readonly moduleName: string;
  readonly path: string;
  readonly exists: boolean;
}

/**
 * Length of an empty list or subpath, which means nothing is left to look at.
 * @hime5 vite-plus-adopt.resolver-node-modules.empty-length
 */
const EMPTY = 0;

/**
 * Resolution features whose state decides the mode a cached non-relative resolution is stored
 * under.
 * @hime5 vite-plus-adopt.resolver-node-modules.feature-names
 */
const FEATURE_NAMES: readonly (keyof ResolutionState["features"])[] = [
  "imports",
  "selfName",
  "exports",
  "patternTrailers",
  "esmMode",
];

/**
 * Tells whether resolution runs with every package feature off, as classic node resolution does.
 */
const hasNoFeatures = ({ features }: ResolutionState): boolean =>
  !pipe(
    FEATURE_NAMES,
    Arr.some((name) => features[name]),
  );

/** Mode a non-relative resolution is cached under, which is none when every feature is off. */
const cacheModeOf = (state: ResolutionState): Option.Option<ResolutionMode> => {
  if (hasNoFeatures(state)) {
    return Option.none();
  }
  if (state.features.esmMode) {
    return Option.some("ESNext");
  }
  return Option.some("CommonJS");
};

/**
 * Returns a resolution cached for the module in the directory, tracing and remembering the cache
 * hit.
 */
const reuseCachedResolution = (lookup: ModuleLookup, state: ResolutionState): SearchResult =>
  state.cache.pipe(
    Option.flatMap((cache) =>
      cache.getFromNonRelative({
        name: lookup.moduleName,
        mode: cacheModeOf(state),
        directory: lookup.directory,
      }),
    ),
    Option.map((result) => {
      traceMessage(state, Messages.resolutionFoundInCache, lookup.moduleName, lookup.directory);
      state.outcome.rememberResultFromCache(result);
      return result.resolvedModule.pipe(
        Option.map((module): Resolved => ({
          path: module.resolvedFileName,
          extension: module.extension,
          packageId: module.packageId,
          originalPath: module.originalPath,
          resolvedUsingTsExtension: module.resolvedUsingTsExtension,
        })),
      );
    }),
  );

/**
 * Resolves a module inside one given node_modules folder, as the package root or one of its
 * subpaths.
 */
const loadModuleFromSpecificNodeModulesDirectory = (
  request: SpecificRequest,
  state: ResolutionState,
): Option.Option<Resolved> => {
  const candidate = normalizePath(combinePaths(request.nodeModulesDirectory, request.moduleName));
  const { packageName, rest } = parsePackageName(request.moduleName);
  const location: PackageLocation = {
    candidate,
    rest,
    packageDirectory: combinePaths(request.nodeModulesDirectory, packageName),
    packageInfo: resolvePackageJsonInfo(candidate, !request.nodeModulesDirectoryExists, state),
  };
  if (rest.length === EMPTY) {
    return resolveInPackage(request, location, state);
  }
  return loadSubpath(request, location, state);
};

/** Looks for the module's declarations under the @types folder of a node_modules folder. */
const loadFromTypesDirectory = (
  folder: NodeModulesFolder,
  state: ResolutionState,
): Option.Option<Resolved> => {
  const atTypes = combinePaths(folder.path, "@types");
  const atTypesExists = folder.exists && !directoryMissing(atTypes, state);
  return loadModuleFromSpecificNodeModulesDirectory(
    {
      extensions: extensionsOf(EXTENSION_KIND.Declaration),
      moduleName: mangleScopedPackageNameWithTrace(folder.moduleName, state),
      nodeModulesDirectory: atTypes,
      nodeModulesDirectoryExists: atTypesExists,
    },
    state,
  );
};

/** Looks for the module in a node_modules folder unless only the @types scope is searched. */
const loadFromPackageFolder = (
  search: NodeModulesSearch,
  folder: NodeModulesFolder,
  state: ResolutionState,
): Option.Option<Resolved> => {
  if (search.typesScopeOnly) {
    return Option.none();
  }
  return loadModuleFromSpecificNodeModulesDirectory(
    {
      extensions: search.extensions,
      moduleName: search.moduleName,
      nodeModulesDirectory: folder.path,
      nodeModulesDirectoryExists: folder.exists,
    },
    state,
  );
};

/**
 * Looks in the node_modules folder of one directory, then in its @types when declarations are
 * wanted.
 */
const loadModuleFromImmediateNodeModulesDirectory = (
  search: NodeModulesSearch,
  state: ResolutionState,
): Option.Option<Resolved> => {
  const path = combinePaths(search.directory, "node_modules");
  const folder: NodeModulesFolder = {
    moduleName: search.moduleName,
    path,
    exists: !directoryMissing(path, state),
  };
  return loadFromPackageFolder(search, folder, state).pipe(
    Option.orElse(() =>
      Option.liftPredicate(search.extensions, (extensions) =>
        extensions.includes("Declaration"),
      ).pipe(Option.flatMap(() => loadFromTypesDirectory(folder, state))),
    ),
  );
};

/**
 * Walks up from the search directory, trying the cache then each node_modules folder, and stops
 * inside node_modules.
 */
const lookupAncestors = (search: NodeModulesSearch, state: ResolutionState): SearchResult =>
  forEachAncestorDirectory(normalizeSlashes(search.directory), (ancestor): SearchResult => {
    if (getBaseFileName(ancestor) === "node_modules") {
      return Option.none();
    }
    const atAncestor = { ...search, directory: ancestor };
    return reuseCachedResolution(atAncestor, state).pipe(
      Option.orElse(() =>
        loadModuleFromImmediateNodeModulesDirectory(atAncestor, state).pipe(
          Option.map((resolved) => Option.some(resolved)),
        ),
      ),
    );
  });

/** First pass of the search, limited to the priority extensions, with a trace line. */
const resolvePreferredWithTrace = (
  search: NodeModulesSearch,
  state: ResolutionState,
): SearchResult => {
  const preferred = intersectExtensions(search.extensions, PRIORITY_KINDS);
  if (preferred.length === EMPTY) {
    return Option.none();
  }
  traceMessage(state, Messages.searchingPreferredExtensions, formatExtensions(preferred));
  return lookupAncestors({ ...search, extensions: preferred }, state);
};

/**
 * Second pass of the search, with the extensions left out of the first one, skipped for types-only
 * searches.
 */
const resolveFallbackWithTrace = (
  search: NodeModulesSearch,
  state: ResolutionState,
): SearchResult => {
  const fallback = subtractExtensions(search.extensions, PRIORITY_KINDS);
  if (fallback.length === EMPTY || search.typesScopeOnly) {
    return Option.none();
  }
  traceMessage(state, Messages.searchingFallbackExtensions, formatExtensions(fallback));
  return lookupAncestors({ ...search, extensions: fallback }, state);
};

/**
 * Resolves a bare specifier from the nearest node_modules upward, as TypeScript does, preferred
 * extensions first.
 */
export const loadModuleFromNearestNodeModulesDirectory: {
  (state: ResolutionState): (search: NodeModulesSearch) => SearchResult;
  (search: NodeModulesSearch, state: ResolutionState): SearchResult;
} = Fn.dual(DATA_FIRST_ARITY, (search: NodeModulesSearch, state: ResolutionState): SearchResult =>
  resolvePreferredWithTrace(search, state).pipe(
    Option.orElse(() => resolveFallbackWithTrace(search, state)),
  ),
);
