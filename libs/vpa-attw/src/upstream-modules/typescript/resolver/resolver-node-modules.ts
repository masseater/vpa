import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { Option, Array as Arr, pipe } from "effect";

import { dual2 } from "#/upstream-modules/typescript/dual.ts";
import {
  mangleScopedPackageNameWithTrace,
  parsePackageName,
  resolvePackageJsonInfo,
} from "#/upstream-modules/typescript/package-json/index.ts";
import {
  combinePaths,
  forEachAncestorDirectory,
  getBaseFileName,
  normalizePath,
  normalizeSlashes,
} from "#/upstream-modules/typescript/paths/index.ts";
import {
  EMIT_MODULE_KIND,
  EXTENSION_KIND,
  Messages,
  PRIORITY_KINDS,
  extensionsOf,
  formatExtensions,
  intersectExtensions,
  subtractExtensions,
  traceMessage,
} from "#/upstream-modules/typescript/resolution/index.ts";
import type {
  ModuleLookup,
  ResolutionMode,
  ResolutionState,
  Resolved,
  SearchResult,
} from "#/upstream-modules/typescript/resolution/index.ts";

import type { PackageLocation, SpecificRequest } from "./resolver-package-loader.ts";
import { loadSubpath, resolveInPackage } from "./resolver-package.ts";
import { directoryMissing } from "./resolver-relative.ts";

/** @hime5 vpa-attw.resolver-node-modules.node-modules-search */
export interface NodeModulesSearch extends ModuleLookup {
  readonly typesScopeOnly: boolean;
}

/** @hime5 vpa-attw.resolver-node-modules.node-modules-folder */
interface NodeModulesFolder {
  readonly moduleName: string;
  readonly path: string;
  readonly exists: boolean;
}

/** @hime5 vpa-attw.resolver-node-modules.no-extensions */
const NO_EXTENSIONS = 0;

/** @hime5 vpa-attw.resolver-node-modules.no-characters */
const NO_CHARACTERS = 0;

/** @hime5 vpa-attw.resolver-node-modules.feature-names */
const FEATURE_NAMES: readonly (keyof ResolutionState["features"])[] = [
  "imports",
  "selfName",
  "exports",
  "patternTrailers",
  "esmMode",
];

const hasNoFeatures = ({ features }: ResolutionState): boolean =>
  !pipe(
    FEATURE_NAMES,
    Arr.some((name) => features[name]),
  );

const cacheModeOf = (state: ResolutionState): Option.Option<ResolutionMode> => {
  if (hasNoFeatures(state)) {
    return Option.none();
  }
  if (state.features.esmMode) {
    return Option.some(EMIT_MODULE_KIND.ESNext);
  }
  return Option.some(EMIT_MODULE_KIND.CommonJS);
};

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
  if (rest.length === NO_CHARACTERS) {
    return resolveInPackage(request, location, state);
  }
  return loadSubpath(request, location, state);
};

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

const loadModuleFromImmediateNodeModulesDirectory = (
  search: NodeModulesSearch,
  state: ResolutionState,
): Option.Option<Resolved> => {
  const path = combinePaths(search.directory, NODE_MODULES_DIRECTORY);
  const folder: NodeModulesFolder = {
    moduleName: search.moduleName,
    path,
    exists: !directoryMissing(path, state),
  };
  return loadFromPackageFolder(search, folder, state).pipe(
    Option.orElse(() =>
      Option.liftPredicate(search.extensions, (extensions) =>
        extensions.includes(EXTENSION_KIND.Declaration),
      ).pipe(Option.flatMap(() => loadFromTypesDirectory(folder, state))),
    ),
  );
};

const lookupAncestors = (search: NodeModulesSearch, state: ResolutionState): SearchResult =>
  forEachAncestorDirectory(normalizeSlashes(search.directory), (ancestor): SearchResult => {
    if (getBaseFileName(ancestor) === NODE_MODULES_DIRECTORY) {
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

const resolvePreferredWithTrace = (
  search: NodeModulesSearch,
  state: ResolutionState,
): SearchResult => {
  const preferred = intersectExtensions(search.extensions, PRIORITY_KINDS);
  if (preferred.length === NO_EXTENSIONS) {
    return Option.none();
  }
  traceMessage(state, Messages.searchingPreferredExtensions, formatExtensions(preferred));
  return lookupAncestors({ ...search, extensions: preferred }, state);
};

const resolveFallbackWithTrace = (
  search: NodeModulesSearch,
  state: ResolutionState,
): SearchResult => {
  const fallback = subtractExtensions(search.extensions, PRIORITY_KINDS);
  if (fallback.length === NO_EXTENSIONS || search.typesScopeOnly) {
    return Option.none();
  }
  traceMessage(state, Messages.searchingFallbackExtensions, formatExtensions(fallback));
  return lookupAncestors({ ...search, extensions: fallback }, state);
};

export const loadModuleFromNearestNodeModulesDirectory = dual2(
  (search: NodeModulesSearch, state: ResolutionState): SearchResult =>
    resolvePreferredWithTrace(search, state).pipe(
      Option.orElse(() => resolveFallbackWithTrace(search, state)),
    ),
);
