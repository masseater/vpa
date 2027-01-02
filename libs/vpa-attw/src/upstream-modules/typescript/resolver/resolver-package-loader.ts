import { Option, Predicate } from "effect";

import { dual2 } from "#/upstream-modules/typescript/dual.ts";
import {
  RESOLUTION_VERSION,
  getVersionPaths,
  withPackageId,
} from "#/upstream-modules/typescript/package-json/index.ts";
import { combinePaths } from "#/upstream-modules/typescript/paths/index.ts";
import { Messages, traceMessage } from "#/upstream-modules/typescript/resolution/index.ts";
import type {
  CandidateRequest,
  PackageJsonInfo,
  PathAndExtension,
  ResolutionState,
  Resolved,
} from "#/upstream-modules/typescript/resolution/index.ts";

import { tryLoadModuleUsingPaths } from "./paths-mapping.ts";
import type { Loader } from "./paths-mapping.ts";
import { loadNodeModuleFromDirectoryWorker } from "./resolver-directory.ts";
import { loadModuleFromFile } from "./resolver-files.ts";
import { nodeLoadModuleByRelativeName } from "./resolver-relative.ts";

/** @hime5 vpa-attw.resolver-package-loader.specific-request */
export interface SpecificRequest {
  readonly extensions: CandidateRequest["extensions"];
  readonly moduleName: string;
  readonly nodeModulesDirectory: string;
  readonly nodeModulesDirectoryExists: boolean;
}

/** @hime5 vpa-attw.resolver-package-loader.package-paths */
export interface PackagePaths {
  readonly candidate: string;
  readonly rest: string;
  readonly packageDirectory: string;
}

/** @hime5 vpa-attw.resolver-package-loader.package-location */
export interface PackageLocation extends PackagePaths {
  readonly packageInfo: Option.Option<PackageJsonInfo>;
}

/** @hime5 vpa-attw.resolver-package-loader.no-characters */
const NO_CHARACTERS = 0;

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

const loadFileFirst = (
  request: CandidateRequest,
  rest: string,
  state: ResolutionState,
): Option.Option<PathAndExtension> => {
  if (rest.length > NO_CHARACTERS || !state.features.esmMode) {
    return loadModuleFromFile(request, state);
  }
  return Option.none();
};

export const specificLoader = dual2(
  (packageInfo: Option.Option<PackageJsonInfo>, rest: string): Loader<Resolved> =>
    (request, state) => {
      const pathAndExtension = loadFileFirst(request, rest, state).pipe(
        Option.orElse(() => loadFromDirectory(request, packageInfo, state)),
        Option.orElse(() => loadEsmIndexFallback(request, packageInfo, state)),
      );
      return withPackageId(packageInfo, pathAndExtension, state);
    },
);

const withoutPackageMetadata = (file: PathAndExtension): Resolved => ({
  ...file,
  packageId: Option.none(),
  originalPath: Option.none(),
});

export const resolveVersionPathsWithTrace = (
  request: SpecificRequest,
  location: PackageLocation,
  state: ResolutionState,
): Option.Option<Option.Option<Resolved>> =>
  Option.liftPredicate(location.rest, (rest) => rest.length > NO_CHARACTERS).pipe(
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
