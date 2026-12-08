import { Array as Arr, Option, Predicate, Record as Rec, Function as Fn } from "effect";
import semver from "semver";

import { Messages, traceMessage } from "./messages.ts";
import { asRecord, resolvePackageJsonFieldWithTrace } from "./package-json-fields.ts";
import type {
  PackageJsonContent,
  PackageJsonInfo,
  ResolutionState,
  VersionPaths,
} from "./resolution-types.ts";

/** @hime5 vite-plus-adopt.types-versions.data-first-arity Argument count at which the typesVersions lookup is called data-first, with the package before the resolution state. */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.types-versions.resolution-version TypeScript version whose resolution behavior is reproduced, matched against typesVersions ranges. */
export const RESOLUTION_VERSION = "5.6.1-rc";

/** @hime5 vite-plus-adopt.types-versions.resolution-version-major-minor Short form of the emulated TypeScript version printed when no typesVersions range matches. */
const RESOLUTION_VERSION_MAJOR_MINOR = "5.6";

/** @hime5 vite-plus-adopt.types-versions.range-options Semver options that let prerelease versions satisfy typesVersions ranges, as TypeScript does. */
const RANGE_OPTIONS = { includePrerelease: true } as const;

const isValidRange = (key: string): boolean =>
  Predicate.isNotNull(semver.validRange(key, RANGE_OPTIONS));

const rangeMatches = (range: string, version: string): boolean =>
  isValidRange(range) && semver.satisfies(version, range, RANGE_OPTIONS);

const traceInvalidRanges = (
  typesVersions: Readonly<Record<string, unknown>>,
  state: ResolutionState,
): void => {
  for (const key of Rec.keys(typesVersions)) {
    if (!isValidRange(key)) {
      traceMessage(state, Messages.packageJsonInvalidTypesVersionsRange, key);
    }
  }
};

const matchingTypesVersions = (
  typesVersions: Readonly<Record<string, unknown>>,
): Option.Option<readonly [string, unknown]> =>
  Arr.findFirst(Rec.toEntries(typesVersions), ([key]) => rangeMatches(key, RESOLUTION_VERSION));

const validateVersionPathsWithTrace = (
  [version, paths]: readonly [string, unknown],
  state: ResolutionState,
): Option.Option<VersionPaths> => {
  if (typeof paths !== "object") {
    traceMessage(
      state,
      Messages.expectedFieldType,
      `typesVersions['${version}']`,
      "object",
      typeof paths,
    );
    return Option.none();
  }
  return Option.some({ version, paths: asRecord(paths) });
};

const selectVersionPathsWithTrace = (
  typesVersions: Readonly<Record<string, unknown>>,
  state: ResolutionState,
): Option.Option<VersionPaths> => {
  traceMessage(state, Messages.packageJsonHasTypesVersions);
  traceInvalidRanges(typesVersions, state);
  const entry = matchingTypesVersions(typesVersions);
  if (Option.isNone(entry)) {
    traceMessage(
      state,
      Messages.packageJsonNoMatchingTypesVersions,
      RESOLUTION_VERSION_MAJOR_MINOR,
    );
    return Option.none();
  }
  return validateVersionPathsWithTrace(entry.value, state);
};

const resolveTypesVersionPathsWithTrace = (
  content: PackageJsonContent,
  state: ResolutionState,
): Option.Option<VersionPaths> =>
  resolvePackageJsonFieldWithTrace(
    content,
    { field: "typesVersions", expected: "object" },
    state,
  ).pipe(
    Option.flatMap((typesVersions) => selectVersionPathsWithTrace(asRecord(typesVersions), state)),
  );

export const getVersionPaths: {
  (state: ResolutionState): (info: PackageJsonInfo) => Option.Option<VersionPaths>;
  (info: PackageJsonInfo, state: ResolutionState): Option.Option<VersionPaths>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (info: PackageJsonInfo, state: ResolutionState): Option.Option<VersionPaths> =>
    info.contents.versionPaths(() =>
      resolveTypesVersionPathsWithTrace(info.contents.packageJsonContent, state),
    ),
);
