import { DEPENDENCY_SECTION } from "@r_masseater/node-repo/kestrion";
import { matcher } from "@r_masseater/quinvaro/glob";
import type { Finding } from "@r_masseater/vpa";
import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
  Function as Fn,
} from "effect";
import { intersects, valid, validRange } from "semver";

import type { Dependency } from "./list-dependencies.ts";
import type { AllowedDependencies, Settings as DependencyRules } from "./settings.ts";

/** @hime5 vpa-dependency-rules.dependency-rules.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa-dependency-rules.dependency-rules.single */
const SINGLE = 1;

const bannedBy =
  (dependencies: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly Finding[] => {
    const isBanned = matcher(globs);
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

/** @hime5 vpa-dependency-rules.dependency-rules.manifest */
const MANIFEST = "package.json";

/** @hime5 vpa-dependency-rules.dependency-rules.current-directory */
const CURRENT_DIRECTORY = "./";

const manifestPattern = (glob: string): string => {
  const pattern = `${glob}/${MANIFEST}`;
  if (Str.startsWith(CURRENT_DIRECTORY)(pattern)) {
    return Str.slice(CURRENT_DIRECTORY.length)(pattern);
  }
  return pattern;
};

const inWorkspace =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    matcher(pipe(globs, Arr.map(manifestPattern)))(dependency.manifest);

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
    matcher(dependencies)(dependency.name) &&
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
    dependency.field === DEPENDENCY_SECTION.dependencies && inWorkspace(globs)(dependency);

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
