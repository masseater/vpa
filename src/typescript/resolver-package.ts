import { Option, Predicate, Record as Rec } from "effect";

import { dual3 } from "#/dual.ts";

import { resolvePackageJsonInfo, withPackageId } from "./package-json.ts";
import { combinePaths } from "./paths.ts";
import type {
  CandidateRequest,
  PackageJsonInfo,
  Resolved,
  ResolutionState,
} from "./resolution-types.ts";
import { loadModuleFromExports } from "./resolver-exports.ts";
import { loadModuleFromFile } from "./resolver-files.ts";
import {
  loadFromDirectory,
  resolveVersionPathsWithTrace,
  specificLoader,
} from "./resolver-package-loader.ts";
import type { PackageLocation, PackagePaths, SpecificRequest } from "./resolver-package-loader.ts";

/**
 * Resolves a package subpath as a file and then as a directory, for packages whose exports map does
 * not apply.
 */
const loadSubpathWithoutExports = (
  request: SpecificRequest,
  location: PackagePaths & { readonly packageInfo: PackageJsonInfo },
  state: ResolutionState,
): Option.Option<Resolved> => {
  const candidateRequest: CandidateRequest = {
    extensions: request.extensions,
    candidate: location.candidate,
    onlyRecordFailures: !request.nodeModulesDirectoryExists,
  };
  const fromFile = loadModuleFromFile(candidateRequest, state);
  if (Option.isSome(fromFile)) {
    return withPackageId(Option.none(), fromFile, state);
  }
  const packageInfo = Option.some(location.packageInfo);
  const fromDirectory = loadFromDirectory(candidateRequest, packageInfo, state);
  return withPackageId(packageInfo, fromDirectory, state);
};

/** Tells whether the package root declares an exports map, which then governs every subpath. */
const rootHasExports = (rootInfo: Option.Option<PackageJsonInfo>): boolean =>
  Option.exists(rootInfo, (info) => Rec.has(info.contents.packageJsonContent, "exports"));

/**
 * Resolves the rest of a specifier inside a located package, through its exports map when the
 * features allow, otherwise through typesVersions and the main fields.
 */
export const resolveInPackage = dual3(
  (
    request: SpecificRequest,
    location: PackageLocation,
    state: ResolutionState,
  ): Option.Option<Resolved> => {
    if (Option.isSome(location.packageInfo)) {
      state.outcome.markResolvedPackageDirectory();
    }
    const exportsInfo = location.packageInfo.pipe(
      Option.filter(
        (info) =>
          state.features.exports && Predicate.isTruthy(info.contents.packageJsonContent["exports"]),
      ),
    );
    if (Option.isSome(exportsInfo)) {
      const subpath = combinePaths(".", location.rest);
      return loadModuleFromExports(
        exportsInfo.value,
        { extensions: request.extensions, subpath },
        state,
      ).pipe(Option.flatten);
    }
    return resolveVersionPathsWithTrace(request, location, state).pipe(
      Option.getOrElse(() =>
        specificLoader(location.packageInfo, location.rest)(
          {
            extensions: request.extensions,
            candidate: location.candidate,
            onlyRecordFailures: !request.nodeModulesDirectoryExists,
          },
          state,
        ),
      ),
    );
  },
);

/**
 * Resolves a subpath found under a nested package.json, deferring to the root package's exports
 * when it has them.
 */
const loadSubpathOfNestedPackage = (
  request: SpecificRequest,
  location: PackagePaths & { readonly packageInfo: PackageJsonInfo },
  state: ResolutionState,
): Option.Option<Resolved> => {
  if (!state.features.exports) {
    return loadSubpathWithoutExports(request, location, state);
  }
  const missing = !request.nodeModulesDirectoryExists;
  const rootInfo = resolvePackageJsonInfo(location.packageDirectory, missing, state);
  if (!rootHasExports(rootInfo)) {
    return loadSubpathWithoutExports(request, location, state);
  }
  return resolveInPackage(request, { ...location, packageInfo: rootInfo }, state);
};

/**
 * Resolves the part of a specifier after the package name, reading the package.json when it was not
 * yet found.
 */
export const loadSubpath = dual3(
  (
    request: SpecificRequest,
    location: PackageLocation,
    state: ResolutionState,
  ): Option.Option<Resolved> => {
    if (Option.isSome(location.packageInfo)) {
      return loadSubpathOfNestedPackage(
        request,
        { ...location, packageInfo: location.packageInfo.value },
        state,
      );
    }
    const missing = !request.nodeModulesDirectoryExists;
    const packageInfo = resolvePackageJsonInfo(location.packageDirectory, missing, state);
    return resolveInPackage(request, { ...location, packageInfo }, state);
  },
);
