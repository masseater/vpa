import {
  Array as Arr,
  Boolean as Bool,
  Option,
  Order,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

/**
 * One problem a check found, with the rule that raised it, the file and optional position, and its
 * message.
 */
export interface Finding {
  readonly rule: string;
  readonly file: string;
  readonly line?: number | undefined;
  readonly column?: number | undefined;
  readonly message: string;
}

/** Outcome of one check: whether it passed and the problems it found. */
export interface Report {
  readonly valid: boolean;
  readonly findings: readonly Finding[];
}

/**
 * Line a finding without a position sorts at, so file-level findings come before positioned ones.
 * @hime5 vite-plus-adopt.report.no-line
 */
const NO_LINE = 0;

/** Builds a check outcome that passes exactly when nothing was found. */
export const reportOf = (findings: readonly Finding[]): Report => ({
  valid: Arr.isReadonlyArrayEmpty(findings),
  findings,
});

/** Combines several check outcomes into one that passes only when all of them passed. */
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

/**
 * Formats the line and column of a finding as colon-prefixed suffixes, leaving out the parts it
 * lacks.
 */
const positionOf = ({ line, column }: Finding): string =>
  pipe(
    [line, column],
    Arr.map(Option.fromUndefinedOr),
    Arr.getSomes,
    Arr.map((value) => `:${String(value)}`),
    Arr.join(""),
  );

/** Orders findings by file and then by line for printing. */
const byPlace: Order.Order<Finding> = Order.combine(
  Order.mapInput(Order.String, ({ file }: Finding) => file),
  Order.mapInput(Order.Number, ({ line }: Finding) => line ?? NO_LINE),
);

/** Identity of a finding used to drop duplicates raised for the same rule, place and message. */
const keyOf = (finding: Finding): string =>
  `${finding.rule}\0${finding.file}${positionOf(finding)}\0${finding.message}`;

/** Renders one rule's findings as an indented block headed by the rule name. */
const ruleBlock = ([rule, findings]: readonly [string, readonly Finding[]]): string =>
  pipe(
    findings,
    Arr.sortWith((finding) => finding, byPlace),
    Arr.map((finding) => `    ${finding.file}${positionOf(finding)}  ${finding.message}`),
    Arr.prepend(`  ${rule}`),
    Arr.join("\n"),
  );

/**
 * Renders findings grouped by rule, deduplicated and sorted, as the text a person reads.
 * @internal
 */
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

/** Check or cross mark shown before a check's name to say whether it passed. */
const markOf = (valid: boolean): string =>
  Bool.match(valid, { onTrue: () => "✓", onFalse: () => "✗" });

/**
 * Renders a check's name with its pass mark, followed by its findings when there are any.
 * @internal
 */
export const describeReport = (name: string, report: Report): string =>
  pipe(
    [`${markOf(report.valid)} ${name}`, formatFindings(report.findings)],
    Arr.filter(Str.isNonEmpty),
    Arr.join("\n"),
  );
