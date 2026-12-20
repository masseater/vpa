import { Array as Arr, Number as Num, Option, pipe } from "effect";

/** @hime5 vpa.diagnostic.finding */
export interface Finding {
  readonly rule: string;
  readonly file: string;
  readonly line?: number | undefined;
  readonly column?: number | undefined;
  readonly length?: number | undefined;
  readonly message: string;
}

/** @hime5 vpa.diagnostic.outcome */
export interface Outcome {
  readonly findings: readonly Finding[];
  readonly files?: number | undefined;
  readonly commits?: number | undefined;
  readonly rules?: number | undefined;
  readonly exitCode?: number | undefined;
}

const subjectOf = ({ files, commits }: Outcome): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(files),
    Option.map((count) => `${String(count)} ファイルを`),
    Option.orElse(() =>
      pipe(
        Option.fromUndefinedOr(commits),
        Option.map((count) => `${String(count)} コミットを`),
      ),
    ),
  );

const rulesOf = ({ rules }: Outcome): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(rules),
    Option.map((count) => `${String(count)} 個のルールで`),
  );

const resultOf = ({ findings }: Outcome): string =>
  Arr.match(findings, {
    onEmpty: () => "検査して、指摘は無い",
    onNonEmpty: (all) => `検査して、指摘が ${String(all.length)} 件`,
  });

/** @internal */
export const summaryOf = (name: string, outcome: Outcome): string =>
  pipe(
    [Option.some(`${name}:`), subjectOf(outcome), rulesOf(outcome), Option.some(resultOf(outcome))],
    Arr.getSomes,
    Arr.join(" "),
  );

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
