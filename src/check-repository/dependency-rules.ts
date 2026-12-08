import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
  Function as Fn,
} from "effect";
import { minimatch } from "minimatch";
import { intersects, valid, validRange } from "semver";

import type { AllowedDependencies, DependencyRules } from "#/config/index.ts";
import type { Finding } from "#/report.ts";
import type { Dependency } from "#/workspace.ts";

/**
 * Argument count at which the dependency check treats its call as data-first.
 * @hime5 vite-plus-adopt.dependency-rules.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Count of distinct specifiers a dependency may have across workspaces before it is reported as a
 * mismatch.
 * @hime5 vite-plus-adopt.dependency-rules.single
 */
const SINGLE = 1;

/** Reports every dependency matching a ban's globs, citing the reason the ban gives. */
const bannedBy =
  (dependencies: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly Finding[] => {
    const isBanned = (name: string): boolean =>
      pipe(
        globs,
        Arr.some((glob) => minimatch(name, glob)),
      );
    return pipe(
      dependencies,
      Arr.filter((dependency) => isBanned(dependency.name)),
      Arr.map((dependency): Finding => ({
        rule: "banned",
        file: dependency.manifest,
        message: `${dependency.field}.${dependency.name} is banned: ${reason}`,
      })),
    );
  };

/**
 * File name of a workspace manifest, appended to workspace globs to match dependency sources.
 * @hime5 vite-plus-adopt.dependency-rules.manifest
 */
const MANIFEST = "package.json";

/** Tells whether a value matches at least one glob. */
const matchesAny =
  (globs: readonly string[]) =>
  (value: string): boolean =>
    pipe(
      globs,
      Arr.some((glob) => minimatch(value, glob)),
    );

/**
 * Matches a leading ./ so workspace globs compare with repository-relative manifest paths.
 * @hime5 vite-plus-adopt.dependency-rules.current-directory
 */
const CURRENT_DIRECTORY = /^\.\//u;

/** Turns a workspace glob into a glob for its package.json. */
const manifestPattern = (glob: string): string =>
  Str.replace(CURRENT_DIRECTORY, "")(`${glob}/${MANIFEST}`);

/** Tells whether a dependency is declared in a workspace matched by the globs. */
const inWorkspace =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    pipe(
      globs,
      Arr.some((glob) => minimatch(dependency.manifest, manifestPattern(glob))),
    );

/**
 * Tells whether a dependency's field is among those an allowance covers, any field when none are
 * listed.
 */
const inFields =
  (fields: AllowedDependencies["fields"]) =>
  (dependency: Dependency): boolean =>
    pipe(
      Option.fromNullishOr(fields),
      Option.match({
        onNone: () => true,
        onSome: (names) => Arr.contains(names, dependency.field),
      }),
    );

/** Tells whether one allowance exempts a dependency by its workspace, name and field. */
const allowedBy =
  (dependency: Dependency) =>
  ({ workspaces, dependencies, fields }: AllowedDependencies): boolean =>
    inWorkspace(workspaces)(dependency) &&
    matchesAny(dependencies)(dependency.name) &&
    inFields(fields)(dependency);

/** Tells whether any allowance in the rules exempts a dependency from bans. */
const isAllowed =
  (rules: DependencyRules) =>
  (dependency: Dependency): boolean =>
    pipe(Rec.values(rules.allowed ?? {}), Arr.some(allowedBy(dependency)));

/** Reports banned dependencies that no allowance exempts. */
const bannedProblems = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Finding[] => {
  const allowed = isAllowed(rules);
  const checked = pipe(dependencies, Arr.filter(Predicate.not(allowed)));
  return pipe(Rec.toEntries(rules.banned ?? {}), Arr.flatMap(bannedBy(checked)));
};

/** Tells whether a runtime dependency belongs to a workspace matched by the globs. */
const inWorkspaces =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    dependency.field === "dependencies" && inWorkspace(globs)(dependency);

/** All workspace globs whose runtime dependencies must be exact versions. */
const exactGlobs = (rules: DependencyRules): readonly string[] =>
  pipe(Rec.values(rules.exactDependencies ?? {}), Arr.flatten);

/**
 * Reports runtime dependencies in the matched workspaces that are not pinned to an exact version,
 * citing the reason.
 */
const notExactBy =
  (dependencies: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly Finding[] =>
    pipe(
      dependencies,
      Arr.filter(inWorkspaces(globs)),
      Arr.filter((dependency) => valid(dependency.specifier) === null),
      Arr.map((dependency): Finding => ({
        rule: "exact-dependencies",
        file: dependency.manifest,
        message: `dependencies.${dependency.name} must be an exact version: ${reason}`,
      })),
    );

/** Reports every dependency that breaks an exact version requirement. */
const exactProblems = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Finding[] =>
  pipe(Rec.toEntries(rules.exactDependencies ?? {}), Arr.flatMap(notExactBy(dependencies)));

/** Groups dependency declarations by package name across workspaces. */
const groupByName = (dependencies: readonly Dependency[]): readonly (readonly Dependency[])[] =>
  Rec.values(Arr.groupBy(dependencies, ({ name }) => name));

/** Formats where and how a dependency is declared, for listing the conflicting declarations. */
const describe = (dependency: Dependency): string =>
  `${dependency.manifest} ${dependency.field} ${dependency.specifier}`;

/**
 * Reports each declaration in a conflicting group, naming the other declarations it conflicts with.
 */
const groupFindings =
  (rule: string, problem: string) =>
  (group: readonly Dependency[]): readonly Finding[] =>
    pipe(
      group,
      Arr.map((dependency): Finding => ({
        rule,
        file: dependency.manifest,
        message: `${dependency.field}.${dependency.name} is ${dependency.specifier}, and ${problem}: ${pipe(
          group,
          Arr.filter((other) => other !== dependency),
          Arr.map(describe),
          Arr.join(", "),
        )}`,
      })),
    );

/** Reports packages that workspaces declare with different specifiers. */
const mismatchProblems = (dependencies: readonly Dependency[]): readonly Finding[] =>
  pipe(
    groupByName(dependencies),
    Arr.filter(
      (group) =>
        new Set(
          pipe(
            group,
            Arr.map(({ specifier }) => specifier),
          ),
        ).size > SINGLE,
    ),
    Arr.flatMap(groupFindings("same-specifier", "other workspaces give another specifier")),
  );

/** Tells whether any two of a package's peer ranges share no version. */
const isDisjoint = (ranges: readonly Dependency[]): boolean =>
  pipe(
    ranges,
    Arr.some((left) =>
      pipe(
        ranges,
        Arr.some((right) => !intersects(left.specifier, right.specifier)),
      ),
    ),
  );

/**
 * Reports peer dependencies whose ranges across workspaces cannot all be satisfied by one version.
 */
const disjointRangeProblems = (peers: readonly Dependency[]): readonly Finding[] =>
  pipe(
    groupByName(peers),
    Arr.map((group) =>
      pipe(
        group,
        Arr.filter(({ specifier }) => validRange(specifier) !== null),
      ),
    ),
    Arr.filter(isDisjoint),
    Arr.flatMap(groupFindings("peer-ranges", "the peer ranges do not intersect with")),
  );

/** Tells whether a dependency is declared as a peer. */
const isPeer = ({ field }: Dependency): boolean => field === "peerDependencies";

/** Reports specifier mismatches among ordinary dependencies and disjoint ranges among peers. */
const versionProblems = (pinned: readonly Dependency[]): readonly Finding[] => {
  const others = pipe(pinned, Arr.filter(Predicate.not(isPeer)));
  const peers = pipe(pinned, Arr.filter(isPeer));
  return [...mismatchProblems(others), ...disjointRangeProblems(peers)];
};

/**
 * Dependencies whose versions are compared across workspaces, leaving out workspace links and those
 * that must be exact.
 */
const comparedDependencies = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Dependency[] => {
  const isExact = inWorkspaces(exactGlobs(rules));
  return pipe(
    dependencies,
    Arr.filter(({ specifier }) => !Str.startsWith("workspace:")(specifier)),
    Arr.filter(Predicate.not(isExact)),
  );
};

/**
 * Checks repository dependencies against the configured bans, exact version requirements and
 * cross-workspace consistency.
 */
export const checkDependencies: {
  (dependencies: readonly Dependency[]): (rules: DependencyRules) => readonly Finding[];
  (rules: DependencyRules, dependencies: readonly Dependency[]): readonly Finding[];
} = Fn.dual(
  DATA_FIRST_ARITY,
  (rules: DependencyRules, dependencies: readonly Dependency[]): readonly Finding[] => [
    ...bannedProblems(rules, dependencies),
    ...exactProblems(rules, dependencies),
    ...versionProblems(comparedDependencies(rules, dependencies)),
  ],
);
