import { toJson, withoutPrefix } from "@r_masseater/quinvaro";
import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, HashSet, Match, Option, Record as Rec, String as Str, pipe } from "effect";

import type { ProblemKindInfo } from "#attw-upstream/problems.js";
import type {
  Analysis,
  EntrypointResolutionProblem,
  FilePairProblem,
  FileTextRangeProblem,
  Problem,
  ProblemKind,
  ResolutionKind,
} from "#attw-upstream/types.js";

import type { EntryPoints } from "./entry-points.ts";
import { DEFAULT_IGNORED_RESOLUTIONS, RESOLUTIONS } from "./settings.ts";
import type { Settings } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Explanation = Pick<ProblemKindInfo, "description" | "docsUrl">;

type Told<One> = One extends Problem
  ? Pick<
      One,
      Extract<
        keyof One,
        | "end"
        | "entrypoint"
        | "fileName"
        | "implementationFileName"
        | "kind"
        | "missing"
        | "moduleSpecifier"
        | "pos"
        | "typesFileName"
      >
    >
  : never;

/** @hime5 vpa-attw.attw-findings.told-problem */
type ToldProblem = Told<Problem>;

/** @internal */
export type Place = Pick<Finding, "column" | "file" | "length" | "line">;

/** @hime5 vpa-attw.attw-findings.start */
const START = 0;

/** @hime5 vpa-attw.attw-findings.first-column */
const FIRST_COLUMN = 1;

/** @hime5 vpa-attw.attw-findings.longest-shown-line */
const LONGEST_SHOWN_LINE = 500;

/**
 * @hime5 vpa-attw.attw-findings.checked
 * @internal
 */
export interface Checked {
  readonly analysis: Pick<Analysis, "entrypoints" | "packageName"> & {
    readonly problems: readonly ToldProblem[];
  };
  readonly entryPoints: EntryPoints;
  readonly explanations: Readonly<Record<ProblemKind, Explanation>>;
  readonly textOf: (file: string) => string;
}

/** @hime5 vpa-attw.attw-findings.subject */
interface Subject {
  readonly name: string;
  readonly place: Option.Option<Place>;
}

/** @hime5 vpa-attw.attw-findings.sighting */
interface Sighting extends Subject {
  readonly kind: ProblemKind;
  readonly resolution: ResolutionKind;
}

/**
 * @hime5 vpa-attw.attw-findings.reported
 * @internal
 */
export interface Reported extends Pick<Finding, "message" | "rule"> {
  readonly place: Option.Option<Place>;
}

const entryIn = ({ entrypoint }: Pick<EntrypointResolutionProblem, "entrypoint">): Subject => ({
  name: `entry point ${toJson(entrypoint)}`,
  place: Option.none(),
});

const rangeAt = (
  file: string,
  text: string,
  { pos, end }: Pick<FileTextRangeProblem, "end" | "pos">,
): Subject => {
  const lines = pipe(text, Str.slice(START, pos), Str.split("\n"));
  const before = Arr.lastNonEmpty(lines).length;
  const after = pipe(text, Str.slice(pos), Str.split("\n"), Arr.headNonEmpty, Str.trimEnd).length;
  const place = { file, line: lines.length, column: before + FIRST_COLUMN, length: end - pos };
  return {
    name: `${file}:${String(place.line)}:${String(place.column)}`,
    place: pipe(
      Option.liftPredicate(place, () => before + after <= LONGEST_SHOWN_LINE),
      Option.orElseSome(() => ({ file })),
    ),
  };
};

const inside = (what: string, { name, place }: Subject): Subject => ({
  name: `${what} in ${name}`,
  place,
});

const subjectIn = ({
  analysis: { packageName },
  textOf,
}: Checked): ((problem: ToldProblem) => Subject) => {
  const inPackage = withoutPrefix(`/node_modules/${packageName}/`);
  const pairIn = ({ typesFileName, implementationFileName }: FilePairProblem): Subject => {
    const file = inPackage(typesFileName);
    return {
      name: `${file} for ${inPackage(implementationFileName)}`,
      place: Option.some({ file }),
    };
  };
  const rangeIn = ({ fileName, pos, end }: FileTextRangeProblem): Subject => {
    const file = inPackage(fileName);
    return rangeAt(file, textOf(file), { pos, end });
  };
  return Match.type<ToldProblem>().pipe(
    Match.discriminatorsExhaustive("kind")({
      NoResolution: entryIn,
      UntypedResolution: entryIn,
      CJSResolvesToESM: entryIn,
      FallbackCondition: entryIn,
      FalseESM: pairIn,
      FalseCJS: pairIn,
      FalseExportDefault: pairIn,
      MissingExportEquals: pairIn,
      NamedExports: (problem) => inside(Arr.join(problem.missing, ", "), pairIn(problem)),
      InternalResolutionError: ({ fileName, end, moduleSpecifier }) => {
        const written = toJson(moduleSpecifier);
        return inside(written, rangeIn({ fileName, pos: end - written.length, end }));
      },
      UnexpectedModuleSyntax: rangeIn,
      CJSOnlyExportsDefault: rangeIn,
    }),
  );
};

const shownIn = (
  { entrypoints, problems }: Checked["analysis"],
  resolution: ResolutionKind,
): readonly ToldProblem[] => {
  const visible = pipe(
    Rec.values(entrypoints),
    Arr.flatMap(({ resolutions }) => resolutions[resolution].visibleProblems ?? []),
    HashSet.fromIterable,
  );
  return pipe(
    problems,
    Arr.filter((_problem, index) => HashSet.has(visible, index)),
  );
};

const findingOf =
  ({ explanations }: Checked) =>
  (same: Arr.NonEmptyReadonlyArray<Sighting>): Reported => {
    const { kind, name, place } = Arr.headNonEmpty(same);
    const { description, docsUrl } = explanations[kind];
    const resolutions = pipe(
      same,
      Arr.map(({ resolution }) => resolution),
      Arr.dedupe,
      Arr.join(", "),
    );
    return {
      rule: `attw/${kind}`,
      message: `${name} (${resolutions}): ${description} ${docsUrl}`,
      place,
    };
  };

/** @internal */
export const findingsOf = (checked: Checked, settings: Settings): readonly Reported[] => {
  const { offersNothing, wildcards } = checked.entryPoints;
  const { ignoreResolutions = DEFAULT_IGNORED_RESOLUTIONS, ignoreProblems = [] } = settings;
  const subjectOf = subjectIn(checked);
  const isWanted = ({ kind }: ToldProblem): boolean =>
    !Arr.contains(ignoreProblems, kind) && !(offersNothing && kind === "NoResolution");
  return [
    ...pipe(
      RESOLUTIONS,
      Arr.difference(ignoreResolutions),
      Arr.flatMap((resolution) =>
        pipe(
          shownIn(checked.analysis, resolution),
          Arr.filter(isWanted),
          Arr.map((problem) => ({ kind: problem.kind, resolution, ...subjectOf(problem) })),
        ),
      ),
      Arr.groupBy(({ kind, name }) => `${kind} ${name}`),
      Rec.values,
      Arr.map(findingOf(checked)),
    ),
    ...pipe(
      wildcards,
      Arr.map((subpath) => ({
        rule: "attw/wildcard-entry",
        message: `${subpath} stands for several entry points, so their types were not checked. List them one by one in exports.`,
        place: Option.none(),
      })),
    ),
  ];
};
