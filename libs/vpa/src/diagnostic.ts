import type { reportFindings } from "@r_masseater/node-repo/findings";
import { Array as Arr, Number as Num, Option, pipe } from "effect";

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

const countOf = (values: readonly (number | undefined)[]): Option.Option<readonly number[]> =>
  pipe(
    values,
    Arr.map(Option.fromUndefinedOr),
    Arr.getSomes,
    Option.liftPredicate(Arr.isReadonlyArrayNonEmpty),
  );

const sumOf = (values: readonly (number | undefined)[]): number | undefined =>
  pipe(countOf(values), Option.map(Num.sumAll), Option.getOrUndefined);

const maxOf = (values: readonly (number | undefined)[]): number | undefined =>
  pipe(
    countOf(values),
    Option.flatMap(
      Arr.match({
        onEmpty: () => Option.none<number>(),
        onNonEmpty: (all) => Option.some(Arr.max(Num.Order)(all)),
      }),
    ),
    Option.getOrUndefined,
  );

/** @internal */
export const mergeOutcomes = (outcomes: readonly Outcome[]): Outcome => ({
  findings: pipe(
    outcomes,
    Arr.flatMap(({ findings }) => findings),
  ),
  files: sumOf(
    pipe(
      outcomes,
      Arr.map(({ files }) => files),
    ),
  ),
  commits: sumOf(
    pipe(
      outcomes,
      Arr.map(({ commits }) => commits),
    ),
  ),
  rules: maxOf(
    pipe(
      outcomes,
      Arr.map(({ rules }) => rules),
    ),
  ),
});
