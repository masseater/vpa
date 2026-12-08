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

/**
 * Argument count at which the typesVersions lookup is called data-first, with the package before
 * the resolution state.
 * @hime5 vite-plus-adopt.types-versions.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * TypeScript version whose resolution behavior is reproduced, matched against typesVersions ranges.
 * @hime5 vite-plus-adopt.types-versions.resolution-version
 */
export const RESOLUTION_VERSION = "5.6.1-rc";

/**
 * Short form of the emulated TypeScript version printed when no typesVersions range matches.
 * @hime5 vite-plus-adopt.types-versions.resolution-version-major-minor
 */
const RESOLUTION_VERSION_MAJOR_MINOR = "5.6";

/**
 * Semver options that let prerelease versions satisfy typesVersions ranges, as TypeScript does.
 * @hime5 vite-plus-adopt.types-versions.range-options
 */
const RANGE_OPTIONS = { includePrerelease: true } as const;

/** Tells whether a typesVersions key parses as a semver range. */
const isValidRange = (key: string): boolean =>
  Predicate.isNotNull(semver.validRange(key, RANGE_OPTIONS));

/** Tells whether a version satisfies a valid typesVersions range. */
const rangeMatches = (range: string, version: string): boolean =>
  isValidRange(range) && semver.satisfies(version, range, RANGE_OPTIONS);

/** Traces every typesVersions key that is not a valid semver range. */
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

/** Finds the first typesVersions entry whose range covers the emulated TypeScript version. */
const matchingTypesVersions = (
  typesVersions: Readonly<Record<string, unknown>>,
): Option.Option<readonly [string, unknown]> =>
  Arr.findFirst(Rec.toEntries(typesVersions), ([key]) => rangeMatches(key, RESOLUTION_VERSION));

/** Accepts a matched typesVersions entry only when its value is an object, tracing a wrong type. */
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

/**
 * Picks the typesVersions paths that apply to the emulated TypeScript version, tracing each step.
 */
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

/** Reads the typesVersions field of a manifest and selects the paths that apply. */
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

/** Returns the memoized typesVersions paths of a package. */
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
