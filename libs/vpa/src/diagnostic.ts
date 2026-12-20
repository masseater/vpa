import {
  Array as Arr,
  Effect,
  FileSystem,
  Number as Num,
  Option,
  Order,
  Predicate,
  String as Str,
  pipe,
} from "effect";
import stringWidth from "string-width";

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

/** @hime5 vpa.diagnostic.first-column */
const FIRST_COLUMN = 1;

/** @hime5 vpa.diagnostic.first-line */
const FIRST_LINE = 1;

/** @hime5 vpa.diagnostic.single */
const SINGLE = 1;

/** @hime5 vpa.diagnostic.minimum-number-width */
const MINIMUM_NUMBER_WIDTH = 2;

/** @hime5 vpa.diagnostic.gutter-padding */
const GUTTER_PADDING = 2;

/** @hime5 vpa.diagnostic.no-line */
const NO_LINE = 0;

const byPlace: Order.Order<Finding> = Order.combine(
  Order.mapInput(Order.String, ({ file }: Finding) => file),
  Order.combine(
    Order.mapInput(Order.Number, ({ line }: Finding) => line ?? NO_LINE),
    Order.mapInput(Order.Number, ({ column }: Finding) => column ?? NO_LINE),
  ),
);

const placeOf = ({ file, line, column }: Finding): string =>
  pipe(
    [line, column],
    Arr.map(Option.fromUndefinedOr),
    Arr.getSomes,
    Arr.map((value) => `:${String(value)}`),
    Arr.join(""),
    (position) => `${file}${position}`,
  );

const keyOf = (finding: Finding): string =>
  `${finding.rule}\0${placeOf(finding)}\0${finding.message}`;

const lineAt = (text: string, line: number): Option.Option<string> =>
  pipe(Str.split(text, "\n"), Arr.get(line - FIRST_LINE));

/** @hime5 vpa.diagnostic.excerpt-line */
interface ExcerptLine {
  readonly line: number;
  readonly text: string;
}

const underlineOf = (finding: Finding, { text }: ExcerptLine): string => {
  const start = (finding.column ?? FIRST_COLUMN) - FIRST_COLUMN;
  const before = stringWidth(Str.slice(NO_LINE, start)(text));
  const rest = Str.slice(start)(text);
  const span = pipe(
    Option.fromUndefinedOr(finding.length),
    Option.map((length) => stringWidth(Str.slice(NO_LINE, length)(rest))),
    Option.getOrElse(() => stringWidth(rest)),
    Num.max(SINGLE),
  );
  return `${Str.repeat(before)(" ")}${Str.repeat(span)("─")}`;
};

const excerptOf = (finding: Finding, source: string, gutter: number): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(finding.line),
    Option.flatMap((line) =>
      pipe(
        lineAt(source, line),
        Option.map((text): ExcerptLine => ({ line, text: Str.trimEnd(text) })),
      ),
    ),
    Option.match({
      onNone: () => [],
      onSome: (shown) => [
        ` ${Str.padStart(gutter - GUTTER_PADDING, " ")(String(shown.line))} │ ${shown.text}`,
        `${Str.repeat(gutter)(" ")}· ${underlineOf(finding, shown)}`,
      ],
    }),
  );

const blockOf =
  (sources: ReadonlyMap<string, string>, gutter: number) =>
  (finding: Finding): string =>
    pipe(
      [
        `  × ${finding.rule}: ${finding.message}`,
        `${Str.repeat(gutter)(" ")}╭─[${placeOf(finding)}]`,
        ...excerptOf(finding, sources.get(finding.file) ?? "", gutter),
        `${Str.repeat(gutter)(" ")}╰────`,
      ],
      Arr.join("\n"),
    );

const gutterOf = (findings: readonly Finding[]): number =>
  pipe(
    findings,
    Arr.map(({ line }) => String(line ?? NO_LINE).length),
    Arr.append(MINIMUM_NUMBER_WIDTH),
    Arr.max(Num.Order),
    Num.sum(GUTTER_PADDING),
  );

const readSources = (
  root: string,
  findings: readonly Finding[],
): Effect.Effect<ReadonlyMap<string, string>, never, FileSystem.FileSystem> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const files = pipe(
      findings,
      Arr.filter(({ line }) => Predicate.isNumber(line)),
      Arr.map(({ file }) => file),
      Arr.dedupe,
    );
    const pairs = yield* Effect.forEach(
      files,
      (file) =>
        fs.readFileString(`${root}/${file}`).pipe(
          Effect.map((text) => Option.some([file, text] as const)),
          Effect.orElseSucceed(() => Option.none<readonly [string, string]>()),
        ),
      { concurrency: "unbounded" },
    );
    return new Map(Arr.getSomes(pairs));
  });

/** @stability experimental */
export const renderFindings = (
  root: string,
  findings: readonly Finding[],
): Effect.Effect<string, never, FileSystem.FileSystem> =>
  Effect.gen(function* render() {
    const distinct = Arr.dedupeWith(findings, (left, right) => keyOf(left) === keyOf(right));
    const unique = Arr.sort(distinct, byPlace);
    const sources = yield* readSources(root, unique);
    const gutter = gutterOf(unique);
    return pipe(unique, Arr.map(blockOf(sources, gutter)), Arr.join("\n\n"));
  });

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
