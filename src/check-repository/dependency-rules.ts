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

/** @hime5 vite-plus-adopt.dependency-rules.data-first-arity Argument count at which the dependency check treats its call as data-first. */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.dependency-rules.single Count of distinct specifiers a dependency may have across workspaces before it is reported as a mismatch. */
const SINGLE = 1;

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

/** @hime5 vite-plus-adopt.dependency-rules.manifest File name of a workspace manifest, appended to workspace globs to match dependency sources. */
const MANIFEST = "package.json";

const matchesAny =
  (globs: readonly string[]) =>
  (value: string): boolean =>
    pipe(
      globs,
      Arr.some((glob) => minimatch(value, glob)),
    );

/** @hime5 vite-plus-adopt.dependency-rules.current-directory Matches a leading ./ so workspace globs compare with repository-relative manifest paths. */
const CURRENT_DIRECTORY = /^\.\//u;

const manifestPattern = (glob: string): string =>
  Str.replace(CURRENT_DIRECTORY, "")(`${glob}/${MANIFEST}`);

const inWorkspace =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    pipe(
      globs,
      Arr.some((glob) => minimatch(dependency.manifest, manifestPattern(glob))),
    );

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

const allowedBy =
  (dependency: Dependency) =>
  ({ workspaces, dependencies, fields }: AllowedDependencies): boolean =>
    inWorkspace(workspaces)(dependency) &&
    matchesAny(dependencies)(dependency.name) &&
    inFields(fields)(dependency);

const isAllowed =
  (rules: DependencyRules) =>
  (dependency: Dependency): boolean =>
    pipe(Rec.values(rules.allowed ?? {}), Arr.some(allowedBy(dependency)));

const bannedProblems = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Finding[] => {
  const allowed = isAllowed(rules);
  const checked = pipe(dependencies, Arr.filter(Predicate.not(allowed)));
  return pipe(Rec.toEntries(rules.banned ?? {}), Arr.flatMap(bannedBy(checked)));
};

const inWorkspaces =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    dependency.field === "dependencies" && inWorkspace(globs)(dependency);

const exactGlobs = (rules: DependencyRules): readonly string[] =>
  pipe(Rec.values(rules.exactDependencies ?? {}), Arr.flatten);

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

const exactProblems = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Finding[] =>
  pipe(Rec.toEntries(rules.exactDependencies ?? {}), Arr.flatMap(notExactBy(dependencies)));

const groupByName = (dependencies: readonly Dependency[]): readonly (readonly Dependency[])[] =>
  Rec.values(Arr.groupBy(dependencies, ({ name }) => name));

const describe = (dependency: Dependency): string =>
  `${dependency.manifest} ${dependency.field} ${dependency.specifier}`;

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

const isPeer = ({ field }: Dependency): boolean => field === "peerDependencies";

const versionProblems = (pinned: readonly Dependency[]): readonly Finding[] => {
  const others = pipe(pinned, Arr.filter(Predicate.not(isPeer)));
  const peers = pipe(pinned, Arr.filter(isPeer));
  return [...mismatchProblems(others), ...disjointRangeProblems(peers)];
};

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
