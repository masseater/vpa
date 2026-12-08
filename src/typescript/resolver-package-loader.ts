import { Option, Predicate, Function as Fn } from "effect";

import { Messages, traceMessage } from "./messages.ts";
import { withPackageId } from "./package-json.ts";
import { tryLoadModuleUsingPaths } from "./paths-mapping.ts";
import type { Loader } from "./paths-mapping.ts";
import { combinePaths } from "./paths.ts";
import type {
  CandidateRequest,
  PackageJsonInfo,
  PathAndExtension,
  Resolved,
  ResolutionState,
} from "./resolution-types.ts";
import { loadNodeModuleFromDirectoryWorker } from "./resolver-directory.ts";
import { loadModuleFromFile } from "./resolver-files.ts";
import { nodeLoadModuleByRelativeName } from "./resolver-relative.ts";
import { RESOLUTION_VERSION, getVersionPaths } from "./types-versions.ts";

/**
 * Argument count of the data-first form of the package loader.
 * @hime5 vite-plus-adopt.resolver-package-loader.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Lookup of a module inside node_modules, with the extensions to try and whether the folder exists.
 */
export interface SpecificRequest {
  readonly extensions: CandidateRequest["extensions"];
  readonly moduleName: string;
  readonly nodeModulesDirectory: string;
  readonly nodeModulesDirectoryExists: boolean;
}

/** Where a package lives and the path requested inside it. */
export interface PackagePaths {
  readonly candidate: string;
  readonly rest: string;
  readonly packageDirectory: string;
}

/** Package paths together with the package.json read from there, if any. */
export interface PackageLocation extends PackagePaths {
  readonly packageInfo: Option.Option<PackageJsonInfo>;
}

/**
 * Length of a subpath that names the package itself.
 * @hime5 vite-plus-adopt.resolver-package-loader.empty
 */
const EMPTY = 0;

/** Resolves a candidate as a package directory through its package.json and typesVersions. */
export const loadFromDirectory = (
  request: CandidateRequest,
  packageInfo: Option.Option<PackageJsonInfo>,
  state: ResolutionState,
): Option.Option<PathAndExtension> =>
  loadNodeModuleFromDirectoryWorker(
    {
      ...request,
      jsonContent: packageInfo.pipe(Option.map((info) => info.contents.packageJsonContent)),
      versionPaths: packageInfo.pipe(Option.flatMap((info) => getVersionPaths(info, state))),
      loadRelative: nodeLoadModuleByRelativeName,
    },
    state,
  );

/** Tries index.js in ESM mode for a package without exports, as TypeScript does. */
const loadEsmIndexFallback = (
  request: CandidateRequest,
  packageInfo: Option.Option<PackageJsonInfo>,
  state: ResolutionState,
): Option.Option<PathAndExtension> =>
  packageInfo.pipe(
    Option.filter(
      (info) =>
        state.features.esmMode && Predicate.isNullish(info.contents.packageJsonContent["exports"]),
    ),
    Option.flatMap(() =>
      loadModuleFromFile(
        { ...request, candidate: combinePaths(request.candidate, "index.js") },
        state,
      ),
    ),
  );

/** Tries the candidate as a file first, unless it is the package root in ESM mode. */
const loadFileFirst = (
  request: CandidateRequest,
  rest: string,
  state: ResolutionState,
): Option.Option<PathAndExtension> => {
  if (rest.length > EMPTY || !state.features.esmMode) {
    return loadModuleFromFile(request, state);
  }
  return Option.none();
};

/**
 * Loads a module inside a package as a file, then as a directory, then through the ESM index
 * fallback, tagging it with the package id.
 */
export const specificLoader: {
  (rest: string): (packageInfo: Option.Option<PackageJsonInfo>) => Loader<Resolved>;
  (packageInfo: Option.Option<PackageJsonInfo>, rest: string): Loader<Resolved>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (packageInfo: Option.Option<PackageJsonInfo>, rest: string): Loader<Resolved> =>
    (request, state) => {
      const pathAndExtension = loadFileFirst(request, rest, state).pipe(
        Option.orElse(() => loadFromDirectory(request, packageInfo, state)),
        Option.orElse(() => loadEsmIndexFallback(request, packageInfo, state)),
      );
      return withPackageId(packageInfo, pathAndExtension, state);
    },
);

/** Marks a file found through typesVersions paths as having no package id or original path. */
const withoutPackageMetadata = (file: PathAndExtension): Resolved => ({
  ...file,
  packageId: Option.none(),
  originalPath: Option.none(),
});

/**
 * Resolves a subpath through the package's typesVersions mapping, tracing the match, when the
 * package has one.
 */
export const resolveVersionPathsWithTrace = (
  request: SpecificRequest,
  location: PackageLocation,
  state: ResolutionState,
): Option.Option<Option.Option<Resolved>> =>
  Option.liftPredicate(location.rest, (rest) => rest.length > EMPTY).pipe(
    Option.flatMap(() =>
      location.packageInfo.pipe(Option.flatMap((info) => getVersionPaths(info, state))),
    ),
    Option.flatMap((versionPaths) => {
      traceMessage(
        state,
        Messages.packageJsonTypesVersionsMatch,
        versionPaths.version,
        RESOLUTION_VERSION,
        location.rest,
      );
      const packageDirectoryExists =
        request.nodeModulesDirectoryExists && state.host.directoryExists(location.packageDirectory);
      return tryLoadModuleUsingPaths(
        {
          extensions: request.extensions,
          moduleName: location.rest,
          baseDirectory: location.packageDirectory,
          paths: versionPaths.paths,
          loader: specificLoader(location.packageInfo, location.rest),
          onlyRecordFailures: !packageDirectoryExists,
          fromFile: withoutPackageMetadata,
        },
        state,
      );
    }),
  );
