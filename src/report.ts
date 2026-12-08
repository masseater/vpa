import {
  Array as Arr,
  Boolean as Bool,
  Option,
  Order,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

export interface Finding {
  readonly rule: string;
  readonly file: string;
  readonly line?: number | undefined;
  readonly column?: number | undefined;
  readonly message: string;
}

export interface Report {
  readonly valid: boolean;
  readonly findings: readonly Finding[];
}

/** @hime5 vite-plus-adopt.report.no-line Line a finding without a position sorts at, so file-level findings come before positioned ones. */
const NO_LINE = 0;

export const reportOf = (findings: readonly Finding[]): Report => ({
  valid: Arr.isReadonlyArrayEmpty(findings),
  findings,
});

export const mergeReports = (reports: readonly Report[]): Report => ({
  valid: pipe(
    reports,
    Arr.every((report) => report.valid),
  ),
  findings: pipe(
    reports,
    Arr.flatMap((report) => report.findings),
  ),
});

const positionOf = ({ line, column }: Finding): string =>
  pipe(
    [line, column],
    Arr.map(Option.fromUndefinedOr),
    Arr.getSomes,
    Arr.map((value) => `:${String(value)}`),
    Arr.join(""),
  );

const byPlace: Order.Order<Finding> = Order.combine(
  Order.mapInput(Order.String, ({ file }: Finding) => file),
  Order.mapInput(Order.Number, ({ line }: Finding) => line ?? NO_LINE),
);

const keyOf = (finding: Finding): string =>
  `${finding.rule}\0${finding.file}${positionOf(finding)}\0${finding.message}`;

const ruleBlock = ([rule, findings]: readonly [string, readonly Finding[]]): string =>
  pipe(
    findings,
    Arr.sortWith((finding) => finding, byPlace),
    Arr.map((finding) => `    ${finding.file}${positionOf(finding)}  ${finding.message}`),
    Arr.prepend(`  ${rule}`),
    Arr.join("\n"),
  );

/** @internal */
export const formatFindings = (findings: readonly Finding[]): string =>
  pipe(
    findings,
    Arr.dedupeWith((left, right) => keyOf(left) === keyOf(right)),
    Arr.groupBy(({ rule }) => rule),
    Rec.toEntries,
    Arr.sortWith(([rule]) => rule, Str.Order),
    Arr.map(ruleBlock),
    Arr.join("\n"),
  );

const markOf = (valid: boolean): string =>
  Bool.match(valid, { onTrue: () => "✓", onFalse: () => "✗" });

/** @internal */
export const describeReport = (name: string, report: Report): string =>
  pipe(
    [`${markOf(report.valid)} ${name}`, formatFindings(report.findings)],
    Arr.filter(Str.isNonEmpty),
    Arr.join("\n"),
  );
