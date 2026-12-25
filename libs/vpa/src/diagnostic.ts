import type { reportFindings } from "@r_masseater/node-repo/findings";
import { Array as Arr, Function as Fn, Number as Num, Option, pipe } from "effect";

type Inspection = Parameters<typeof reportFindings>[0];

/**
 * @hime5 vpa.diagnostic.fix
 * @stability experimental
 */
export interface Fix {
  readonly range: readonly [start: number, end: number];
  readonly text: string;
}

type Reported = Inspection["findings"][number];

/**
 * @hime5 vpa.diagnostic.finding
 * @stability experimental
 */
export interface Finding extends Reported {
  readonly fix?: Fix | undefined;
}

/**
 * @hime5 vpa.diagnostic.outcome
 * @stability experimental
 */
export interface Outcome extends Omit<Inspection, "findings"> {
  readonly findings: readonly Finding[];
  readonly readsWholeRepository?: boolean;
}

/** @hime5 vpa.diagnostic.count */
type Count = {
  [Key in keyof Outcome]-?: Outcome[Key] extends number | undefined ? Key : never;
}[keyof Outcome];

const together =
  (combine: (counts: Arr.NonEmptyReadonlyArray<number>) => number) =>
  (outcomes: readonly Outcome[], count: Count): number | undefined =>
    pipe(
      outcomes,
      Arr.map((outcome) => Option.fromUndefinedOr(outcome[count])),
      Arr.getSomes,
      Arr.match({ onEmpty: Fn.constUndefined, onNonEmpty: combine }),
    );

const sumOf = together(Num.sumAll);

const mostOf = together(Arr.max(Num.Order));

/** @internal */
export const mergeOutcomes = (outcomes: readonly Outcome[]): Outcome => ({
  findings: pipe(
    outcomes,
    Arr.flatMap(({ findings }) => findings),
  ),
  files: sumOf(outcomes, "files"),
  commits: sumOf(outcomes, "commits"),
  packages: sumOf(outcomes, "packages"),
  rules: mostOf(outcomes, "rules"),
  readsWholeRepository: pipe(
    outcomes,
    Arr.some((outcome) => outcome.readsWholeRepository === true),
  ),
});
