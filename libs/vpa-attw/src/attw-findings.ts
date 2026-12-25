import { stringsIn, withoutPrefix } from "@r_masseater/quinvaro";
import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, HashSet, Record as Rec, pipe } from "effect";

import type { Analysis, Problem } from "#attw-upstream/types.js";

import type { EntryPoints } from "./entry-points.ts";
import { DEFAULT_IGNORED_RESOLUTIONS } from "./settings.ts";
import type { Settings } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Found = Pick<Problem, "kind">;

/** @hime5 vpa-attw.attw-findings.details */
const DETAILS = [
  "entrypoint",
  "resolutionKind",
  "typesFileName",
  "implementationFileName",
  "missing",
  "fileName",
  "moduleSpecifier",
  "resolutionOption",
];

/**
 * @hime5 vpa-attw.attw-findings.checked
 * @internal
 */
export interface Checked {
  readonly analysis: Pick<Analysis, "entrypoints" | "packageName"> & {
    readonly problems: readonly Found[];
  };
  readonly entryPoints: EntryPoints;
}

const shownIn = (
  { entrypoints }: Checked["analysis"],
  { ignoreResolutions = DEFAULT_IGNORED_RESOLUTIONS }: Settings,
): HashSet.HashSet<number> =>
  pipe(
    Rec.values(entrypoints),
    Arr.flatMap(({ resolutions }) => Rec.values(resolutions)),
    Arr.filter(({ resolutionKind }) => !Arr.contains(ignoreResolutions, resolutionKind)),
    Arr.flatMap(({ visibleProblems = [] }) => visibleProblems),
    HashSet.fromIterable,
  );

const detailsOf = (problem: Readonly<Record<string, unknown>>): readonly string[] =>
  pipe(
    DETAILS,
    Arr.flatMap((key) => stringsIn(problem[key])),
  );

const messageOf = (packageName: string, problem: Found): string => {
  const details = pipe(detailsOf(problem), Arr.map(withoutPrefix(`/node_modules/${packageName}/`)));
  return `${problem.kind} (${Arr.join(details, " ")})`;
};

/** @internal */
export const findingsOf = (
  { analysis, entryPoints: { offersNothing, wildcards } }: Checked,
  settings: Settings,
): readonly Omit<Finding, "file">[] => {
  const { packageName, problems } = analysis;
  const shown = shownIn(analysis, settings);
  const isWanted = ({ kind }: Found): boolean =>
    !Arr.contains(settings.ignoreProblems ?? [], kind) &&
    !(offersNothing && kind === "NoResolution");
  return [
    ...pipe(
      problems,
      Arr.filter((problem, index) => HashSet.has(shown, index) && isWanted(problem)),
      Arr.map((problem) => ({
        rule: `attw/${problem.kind}`,
        message: messageOf(packageName, problem),
      })),
    ),
    ...pipe(
      wildcards,
      Arr.map((subpath) => ({
        rule: "attw/wildcard-entry",
        message: `${subpath} stands for several entry points, so their types were not checked. List them one by one in exports.`,
      })),
    ),
  ];
};
