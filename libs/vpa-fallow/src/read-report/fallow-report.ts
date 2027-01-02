import { Array as Arr, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { EVERY_FILE } from "#/every-file.ts";
import type { Finding } from "#/tool-types.ts";

import {
  Diagnostics,
  NO_SOURCES,
  ThresholdOverrides,
  idleSettings,
  idleThresholds,
  noteOfDiagnostic,
  unseenInputs,
} from "./fallow-notices.ts";
import type { FallowDiagnostic, FallowThresholdOverride } from "./fallow-notices.ts";

/** @hime5 vpa-fallow.fallow-report.region */
const Region = Schema.Struct({
  startLine: Schema.optionalKey(Schema.Finite),
  startColumn: Schema.optionalKey(Schema.Finite),
});

/** @hime5 vpa-fallow.fallow-report.artifact-location */
const ArtifactLocation = Schema.Struct({ uri: Schema.String });

/** @hime5 vpa-fallow.fallow-report.physical-location */
const PhysicalLocation = Schema.Struct({
  artifactLocation: Schema.optionalKey(ArtifactLocation),
  region: Schema.optionalKey(Region),
});

/** @hime5 vpa-fallow.fallow-report.location */
const Location = Schema.Struct({ physicalLocation: Schema.optionalKey(PhysicalLocation) });

/** @hime5 vpa-fallow.fallow-report.locations */
const Locations = Location.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-fallow.fallow-report.message */
const Message = Schema.Struct({ text: Schema.String });

/** @hime5 vpa-fallow.fallow-report.fingerprints */
const Fingerprints = Schema.Record(Schema.String, Schema.String).pipe(Schema.optionalKey);

/** @hime5 vpa-fallow.fallow-report.reported-result */
const ReportedResult = Schema.Struct({
  ruleId: Schema.String,
  level: Schema.optionalKey(Schema.String),
  message: Message,
  locations: Locations,
  partialFingerprints: Fingerprints,
});

/** @hime5 vpa-fallow.fallow-report.actions */
const Actions = Schema.String.pipe(Schema.Array, Schema.NullOr);

/** @hime5 vpa-fallow.fallow-report.notification */
const Notification = Schema.Struct({
  message: Message,
  properties: Schema.Struct({ reasonCode: Schema.NullOr(Schema.String), actions: Actions }),
});

/** @hime5 vpa-fallow.fallow-report.notifications */
const Notifications = Notification.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-fallow.fallow-report.invocation */
const Invocation = Schema.Struct({ toolExecutionNotifications: Notifications });

/** @hime5 vpa-fallow.fallow-report.invocations */
const Invocations = Invocation.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-fallow.fallow-report.run */
const Run = Schema.Struct({ results: Schema.Array(ReportedResult), invocations: Invocations });

/** @hime5 vpa-fallow.fallow-report.sarif */
const Sarif = Schema.Struct({ runs: Schema.Array(Run) });

/** @hime5 vpa-fallow.fallow-report.gate */
const Gate = Schema.Struct({ status: Schema.String, enforced: Schema.Boolean });

/** @hime5 vpa-fallow.fallow-report.entry-points */
const EntryPoints = Schema.Struct({ total: Schema.Finite });

/** @hime5 vpa-fallow.fallow-report.dead-code */
const DeadCode = Schema.Struct({ entry_points: Schema.optionalKey(EntryPoints) });

/** @hime5 vpa-fallow.fallow-report.unreferenced-css-class */
const UnreferencedCssClass = Schema.Struct({ class: Schema.String, path: Schema.String });

/** @hime5 vpa-fallow.fallow-report.css-analytics */
const CssAnalytics = Schema.Struct({
  unreferenced_css_classes: UnreferencedCssClass.pipe(Schema.Array, Schema.optionalKey),
});

/** @hime5 vpa-fallow.fallow-report.detailed */
const Detailed = Schema.Struct({
  finding_id: Schema.String,
  details: Schema.optionalKey(Schema.Unknown),
});

/** @hime5 vpa-fallow.fallow-report.involved */
const Involved = Schema.Struct({ files: Schema.Array(Schema.String) });

/** @hime5 vpa-fallow.fallow-report.report */
const Report = Schema.Struct({
  css_analytics: Schema.optionalKey(CssAnalytics),
  findings: Detailed.pipe(Schema.Array, Schema.optionalKey),
  ...DeadCode.fields,
  check: Schema.optionalKey(DeadCode),
  gate_outcomes: Schema.Record(Schema.String, Gate),
  workspace_diagnostics: Diagnostics,
  threshold_overrides: ThresholdOverrides,
});

const decodeSarif = Schema.decodeUnknownOption(Schema.fromJsonString(Sarif));

const decodeInvolved = Schema.decodeUnknownOption(Involved);

const decodeReport = Schema.decodeUnknownOption(Schema.fromJsonString(Report));

type SarifResult = typeof ReportedResult.Type;

type SarifNotification = typeof Notification.Type;

type FallowReport = typeof Report.Type;

type Physical = typeof PhysicalLocation.Type;

/**
 * @hime5 vpa-fallow.fallow-report.ran
 * @internal
 */
export interface Ran {
  readonly args: readonly string[];
  readonly code: number;
  readonly sarif: string;
  readonly report: string;
  readonly said: string;
}

/** @hime5 vpa-fallow.fallow-report.unreferenced-class */
interface UnreferencedClass {
  readonly name: string;
  readonly file: string;
  readonly message: string;
}

/** @hime5 vpa-fallow.fallow-report.answer */
interface Answer {
  readonly entryPoints: Option.Option<number>;
  readonly results: readonly SarifResult[];
}

/**
 * @hime5 vpa-fallow.fallow-report.read
 * @internal
 */
export interface Read {
  readonly args: readonly string[];
  readonly results: readonly Finding[];
  readonly involved: ReadonlyMap<Finding, readonly string[]>;
  readonly notes: readonly Finding[];
  readonly unreferencedClasses: readonly UnreferencedClass[];
  readonly idle: readonly FallowDiagnostic[];
  readonly idleLimits: readonly FallowThresholdOverride[];
  readonly answer: Answer;
  readonly hasSources: boolean;
}

/** @hime5 vpa-fallow.fallow-report.found */
interface Found {
  readonly results: readonly SarifResult[];
  readonly involved: ReadonlyMap<string, readonly string[]>;
  readonly notifications: readonly SarifNotification[];
  readonly diagnostics: readonly FallowDiagnostic[];
  readonly gates: readonly string[];
}

/** @hime5 vpa-fallow.fallow-report.passed */
const PASSED = 0;

/** @hime5 vpa-fallow.fallow-report.gate-failed */
const GATE_FAILED = 1;

/** @hime5 vpa-fallow.fallow-report.finished */
const FINISHED: readonly number[] = [PASSED, GATE_FAILED];

/** @hime5 vpa-fallow.fallow-report.finding-id */
const FINDING_ID = "fallowFinding/v1";

/** @hime5 vpa-fallow.fallow-report.root */
const ROOT = ".";

/** @hime5 vpa-fallow.fallow-report.advisory-levels */
const ADVISORY_LEVELS: readonly string[] = ["warning", "note"];

/** @hime5 vpa-fallow.fallow-report.clone-rule */
const CLONE_RULE = "fallow/code-duplication";

/** @hime5 vpa-fallow.fallow-report.untested-rules */
const UNTESTED_RULES: readonly string[] = ["fallow/untested-file", "fallow/untested-export"];

/** @hime5 vpa-fallow.fallow-report.miscounted-selector */
const MISCOUNTED_SELECTOR = "[css-selector-complexity] complex-selector: ";

/** @hime5 vpa-fallow.fallow-report.partial-analysis */
const PARTIAL_ANALYSIS = "partial-analysis";

/** @hime5 vpa-fallow.fallow-report.unparsed */
const UNPARSED: readonly string[] = ["source-parse-degraded", "source-nesting-too-deep"];

/** @hime5 vpa-fallow.fallow-report.log-prefix */
const LOG_PREFIX = /^\s*[\d.]+s\s+WARN\s+/u;

/** @hime5 vpa-fallow.fallow-report.about-classes */
const ABOUT_CLASSES = /^(?:usedClassMembers|ignoreDecorators) /u;

const physicalOf = (result: SarifResult): Physical =>
  pipe(
    Option.fromUndefinedOr(result.locations),
    Option.flatMap(Arr.head),
    Option.flatMap(({ physicalLocation }) => Option.fromUndefinedOr(physicalLocation)),
    Option.getOrElse((): Physical => ({})),
  );

const decoded = Option.liftThrowable(decodeURIComponent);

const pathOf = (uri: string): string =>
  pipe(
    decoded(uri),
    Option.getOrElse(() => uri),
  );

const findingOf = (result: SarifResult): Finding => {
  const { artifactLocation, region = {} } = physicalOf(result);
  return {
    rule: result.ruleId,
    file: pipe(
      Option.fromUndefinedOr(artifactLocation),
      Option.map(({ uri }) => pathOf(uri)),
      Option.getOrElse(() => ROOT),
    ),
    line: region.startLine,
    column: region.startColumn,
    message: result.message.text,
  };
};

const noteAs =
  (rule: string) =>
  (message: string): Finding => ({ rule, file: ROOT, message });

const noteOfNotification = ({ message, properties }: SarifNotification): Finding => {
  const rule = pipe(
    Option.fromNullOr(properties.reasonCode),
    Option.getOrElse(() => PARTIAL_ANALYSIS),
  );
  return pipe(
    Option.fromNullOr(properties.actions),
    Option.getOrElse((): readonly string[] => []),
    Arr.prepend(message.text),
    Arr.join(" "),
    noteAs(rule),
  );
};

const isError = ({ level = "error" }: SarifResult): boolean =>
  !Arr.contains(ADVISORY_LEVELS, level);

const isClone = ({ ruleId }: SarifResult): boolean => ruleId === CLONE_RULE;

const isMiscounted = ({ message }: SarifResult): boolean =>
  Str.startsWith(MISCOUNTED_SELECTOR)(message.text);

const isUntested = ({ ruleId }: SarifResult): boolean => Arr.contains(UNTESTED_RULES, ruleId);

/** @hime5 vpa-fallow.fallow-report.failing-results */
const FAILING_RESULTS: Readonly<Record<string, (result: SarifResult) => boolean>> = {
  "error-severity-findings": isError,
  "health-findings": isError,
  "health-coverage-gaps": isUntested,
  "duplication-findings": isClone,
  "duplication-threshold": isClone,
  "security-advisory": () => true,
};

/** @hime5 vpa-fallow.fallow-report.failing-notes */
const FAILING_NOTES: Readonly<Record<string, (found: Found) => readonly Finding[]>> = {
  "type-aware-require": ({ notifications }) =>
    pipe(
      notifications,
      Arr.map((notification) => noteOfNotification(notification)),
    ),
  "parse-error": ({ diagnostics }) =>
    pipe(
      diagnostics,
      Arr.filter(({ kind }) => Arr.contains(UNPARSED, kind)),
      Arr.map((diagnostic) => noteOfDiagnostic(diagnostic)),
    ),
};

const involvedIn = ({ findings = [] }: FallowReport): ReadonlyMap<string, readonly string[]> =>
  new Map(
    pipe(
      findings,
      Arr.map(({ finding_id, details }) =>
        pipe(
          decodeInvolved(details),
          Option.map(({ files }) => [finding_id, files] as const),
        ),
      ),
      Arr.getSomes,
    ),
  );

const foundIn = ({ runs }: typeof Sarif.Type, report: FallowReport): Found => ({
  results: pipe(
    runs,
    Arr.flatMap(({ results }) => results),
  ),
  involved: involvedIn(report),
  notifications: pipe(
    runs,
    Arr.flatMap(({ invocations = [] }) => invocations),
    Arr.flatMap(({ toolExecutionNotifications = [] }) => toolExecutionNotifications),
  ),
  diagnostics: report.workspace_diagnostics ?? [],
  gates: pipe(
    Rec.toEntries(report.gate_outcomes),
    Arr.filter(([, { status, enforced }]) => enforced && status === "fail"),
    Arr.map(([gate]) => gate),
  ),
});

const failsAt =
  (gate: string) =>
  (result: SarifResult): boolean =>
    pipe(
      Rec.get(FAILING_RESULTS, gate),
      Option.exists((fails) => fails(result)),
    );

/** @hime5 vpa-fallow.fallow-report.failing */
interface Failing {
  readonly finding: Finding;
  readonly files: Option.Option<readonly string[]>;
}

const filesInvolved =
  (involved: Found["involved"]) =>
  ({ partialFingerprints = {} }: SarifResult): Failing["files"] =>
    pipe(
      Rec.get(partialFingerprints, FINDING_ID),
      Option.flatMap((id) => Option.fromUndefinedOr(involved.get(id))),
    );

const failingResults = ({ results, involved, gates }: Found): readonly Failing[] =>
  pipe(
    results,
    Arr.filter((result) => !isMiscounted(result)),
    Arr.filter(
      (result) =>
        isError(result) ||
        pipe(
          gates,
          Arr.some((gate) => failsAt(gate)(result)),
        ),
    ),
    Arr.map((result) => ({ finding: findingOf(result), files: filesInvolved(involved)(result) })),
  );

const involvedBy = (failing: readonly Failing[]): Read["involved"] =>
  new Map(
    pipe(
      failing,
      Arr.map(({ finding, files }) =>
        pipe(
          files,
          Option.map((all) => [finding, all] as const),
        ),
      ),
      Arr.getSomes,
    ),
  );

/** @hime5 vpa-fallow.fallow-report.said-lines */
interface Said {
  readonly warnings: readonly string[];
  readonly others: readonly string[];
}

const saidLines = (said: string): Said => {
  const lines = pipe(
    Str.split(said, "\n"),
    Arr.filter((line) => Str.isNonEmpty(Str.trim(line))),
  );
  return {
    warnings: pipe(
      lines,
      Arr.filter((line) => LOG_PREFIX.test(line)),
      Arr.map(Str.replace(LOG_PREFIX, "")),
    ),
    others: pipe(
      lines,
      Arr.filter((line) => !LOG_PREFIX.test(line)),
      Arr.map(Str.trim),
    ),
  };
};

/** @internal */
export const commandLineOf = ({ args }: Pick<Ran, "args">): string =>
  Arr.join(["fallow", ...args], " ");

const gateNotes =
  (found: Found, ran: Ran, { others }: Said) =>
  (gate: string): readonly Finding[] => {
    const notes = pipe(
      Rec.get(FAILING_NOTES, gate),
      Option.map((notesOf) => notesOf(found)),
      Option.getOrElse((): readonly Finding[] => []),
    );
    const isExplained =
      Arr.isReadonlyArrayNonEmpty(notes) || pipe(found.results, Arr.some(failsAt(gate)));
    if (isExplained) {
      return notes;
    }
    return [
      noteAs(gate)(Arr.join([`${commandLineOf(ran)} failed at the gate ${gate}.`, ...others], " ")),
    ];
  };

const exitNotes = ({ gates }: Found, ran: Ran, { others }: Said): readonly Finding[] => {
  if (ran.code === PASSED || Arr.isReadonlyArrayNonEmpty(gates)) {
    return [];
  }
  return [
    noteAs("exit-code")(Arr.join([`${commandLineOf(ran)} failed at no gate.`, ...others], " ")),
  ];
};

const holdsAfter =
  ({ args }: Ran) =>
  (warning: string): boolean =>
    Arr.contains(args, EVERY_FILE) || !ABOUT_CLASSES.test(warning);

const notesOf = (found: Found, ran: Ran): readonly Finding[] => {
  const said = saidLines(ran.said);
  return [
    ...pipe(found.gates, Arr.flatMap(gateNotes(found, ran, said))),
    ...exitNotes(found, ran, said),
    ...unseenInputs(found.diagnostics),
    ...pipe(said.warnings, Arr.filter(holdsAfter(ran)), Arr.map(noteAs("warning"))),
  ];
};

const unreferencedClassesIn = ({
  css_analytics: { unreferenced_css_classes = [] } = {},
}: FallowReport): readonly UnreferencedClass[] =>
  pipe(
    unreferenced_css_classes,
    Arr.map(({ class: name, path }) => ({
      name,
      file: path,
      message: `[css-dead-surface] unreferenced-css-class: \`${name}\``,
    })),
  );

const answerIn = ({ entry_points, check = {} }: FallowReport, { results }: Found): Answer => ({
  entryPoints: pipe(
    Option.fromUndefinedOr(entry_points),
    Option.orElse(() => Option.fromUndefinedOr(check.entry_points)),
    Option.map(({ total }) => total),
  ),
  results,
});

/** @internal */
export const readRan = (ran: Ran): Option.Option<Read> =>
  pipe(
    Option.all([decodeSarif(ran.sarif), decodeReport(ran.report)]),
    Option.filter(() => Arr.contains(FINISHED, ran.code)),
    Option.map(([sarif, report]) => ({ report, found: foundIn(sarif, report) })),
    Option.map(({ report, found }) => ({ report, found, failing: failingResults(found) })),
    Option.map(({ report, found, failing }) => ({
      args: ran.args,
      results: pipe(
        failing,
        Arr.map(({ finding }) => finding),
      ),
      involved: involvedBy(failing),
      notes: notesOf(found, ran),
      idle: idleSettings(found.diagnostics),
      idleLimits: idleThresholds(report.threshold_overrides),
      unreferencedClasses: unreferencedClassesIn(report),
      answer: answerIn(report, found),
      hasSources: !pipe(
        found.diagnostics,
        Arr.some(({ kind }) => kind === NO_SOURCES),
      ),
    })),
  );
