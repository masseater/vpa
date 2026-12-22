import type { reportFindings } from "@r_masseater/node-repo/findings";
import { Array as Arr, Number as Num, Option, pipe } from "effect";

export type Outcome = Parameters<typeof reportFindings>[0];

export type Finding = Outcome["findings"][number];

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
