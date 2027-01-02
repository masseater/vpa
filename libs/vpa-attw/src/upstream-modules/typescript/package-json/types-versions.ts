import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";
import semver from "semver";

import { dual2 } from "#/upstream-modules/typescript/dual.ts";
import { Messages, traceMessage } from "#/upstream-modules/typescript/resolution/index.ts";
import type {
  PackageJsonContent,
  PackageJsonInfo,
  ResolutionState,
  VersionPaths,
} from "#/upstream-modules/typescript/resolution/index.ts";

import { asRecord, resolvePackageJsonFieldWithTrace } from "./package-json-fields.ts";

/** @hime5 vpa-attw.types-versions.resolution-version */
export const RESOLUTION_VERSION = "5.6.1-rc";

/** @hime5 vpa-attw.types-versions.resolution-version-major-minor */
const RESOLUTION_VERSION_MAJOR_MINOR = "5.6";

/** @hime5 vpa-attw.types-versions.range-options */
const RANGE_OPTIONS = { includePrerelease: true } as const;

const isValidRange = (key: string): boolean =>
  Predicate.isNotNull(semver.validRange(key, RANGE_OPTIONS));

const rangeMatches = (range: string, version: string): boolean =>
  isValidRange(range) && semver.satisfies(version, range, RANGE_OPTIONS);

const traceInvalidRanges = (
  typesVersions: Readonly<Record<string, unknown>>,
  state: ResolutionState,
): readonly string[] =>
  pipe(
    Rec.keys(typesVersions),
    Arr.filter((key) => !isValidRange(key)),
    Arr.map((key) => traceMessage(state, Messages.packageJsonInvalidTypesVersionsRange, key)),
  );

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

export const getVersionPaths = dual2(
  (info: PackageJsonInfo, state: ResolutionState): Option.Option<VersionPaths> =>
    info.contents.versionPaths(() =>
      resolveTypesVersionPathsWithTrace(info.contents.packageJsonContent, state),
    ),
);
