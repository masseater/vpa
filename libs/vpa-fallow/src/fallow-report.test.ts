import { toJson } from "@r_masseater/quinvaro";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { GeneratedHistories, Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Equal,
  Option,
  Order,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { array, boolean, constantFrom, record, subarray, uniqueArray } from "fast-check";

import { readRan } from "./fallow-report.ts";
import type { Ran, Read } from "./fallow-report.ts";

type Finding = Read["results"][number];

/** @hime5 vpa-fallow.test.fallow-report.result */
interface Result {
  readonly rule: string;
  readonly level: string;
  readonly file: string;
  readonly place: string;
}

/** @hime5 vpa-fallow.test.fallow-report.gate */
interface Gate {
  readonly name: string;
  readonly status: string;
  readonly enforced: boolean;
}

/** @hime5 vpa-fallow.test.fallow-report.diagnostic */
interface Diagnostic {
  readonly kind: string;
  readonly degrades: string;
}

/** @hime5 vpa-fallow.test.fallow-report.notice */
interface Notice {
  readonly reason: string;
  readonly actions: readonly string[];
  readonly hasActions: boolean;
}

/** @hime5 vpa-fallow.test.fallow-report.plan */
interface Plan {
  readonly code: number;
  readonly text: string;
  readonly results: readonly Result[];
  readonly gates: readonly Gate[];
  readonly diagnostics: readonly Diagnostic[];
  readonly notices: readonly Notice[];
  readonly lines: readonly string[];
}

/** @hime5 vpa-fallow.test.fallow-report.case */
interface Case {
  readonly name: string;
  readonly plan: Partial<Plan>;
}

/** @hime5 vpa-fallow.test.fallow-report.runs */
const RUNS = 200;

/** @hime5 vpa-fallow.test.fallow-report.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-fallow.test.fallow-report.most */
const MOST = { maxLength: 3 };

/** @hime5 vpa-fallow.test.fallow-report.authority */
const AUTHORITY = "libs/vpa-fallow/skills/find-dead-code/SKILL.md, What is reported";

/** @hime5 vpa-fallow.test.fallow-report.limits */
const LIMITS =
  "At most three results, diagnostics, notifications and lines in one run, and the gates, levels and kinds of diagnostics that fallow 3.59 writes.";

/** @hime5 vpa-fallow.test.fallow-report.passed */
const PASSED = 0;

/** @hime5 vpa-fallow.test.fallow-report.failed */
const FAILED = 1;

/** @hime5 vpa-fallow.test.fallow-report.refused */
const REFUSED = 2;

/** @hime5 vpa-fallow.test.fallow-report.crashed */
const CRASHED = 101;

/** @hime5 vpa-fallow.test.fallow-report.absent */
const ABSENT = "absent";

/** @hime5 vpa-fallow.test.fallow-report.line */
const LINE = "line";

/** @hime5 vpa-fallow.test.fallow-report.column */
const COLUMN = "line and column";

/** @hime5 vpa-fallow.test.fallow-report.nothing */
const NOTHING = "no readable report";

/** @hime5 vpa-fallow.test.fallow-report.command */
const COMMAND = "fallow dead-code";

/** @hime5 vpa-fallow.test.fallow-report.whole */
const WHOLE = "whole";

/** @hime5 vpa-fallow.test.fallow-report.clone */
const CLONE = "fallow/code-duplication";

/** @hime5 vpa-fallow.test.fallow-report.untested */
const UNTESTED = ["fallow/untested-file", "fallow/untested-export"];

/** @hime5 vpa-fallow.test.fallow-report.partial-types */
const PARTIAL_TYPES = "type-aware-require";

/** @hime5 vpa-fallow.test.fallow-report.no-sources */
const NO_SOURCES = "no-source-files-analyzed";

/** @hime5 vpa-fallow.test.fallow-report.unparsed */
const UNPARSED = ["source-parse-degraded", "source-nesting-too-deep"];

/** @hime5 vpa-fallow.test.fallow-report.ignored */
const IGNORED = ["excluded-by-default-ignore", "unknown-security-category"];

/** @hime5 vpa-fallow.test.fallow-report.other-kinds */
const OTHER_KINDS = [NO_SOURCES, "skipped-large-file", "boundaries-not-configured"];

const isErrorLevel = (level: string): boolean => level === "error" || level === ABSENT;

/** @hime5 vpa-fallow.test.fallow-report.counted */
const COUNTED: Readonly<Record<string, (result: Result) => boolean>> = {
  "error-severity-findings": ({ level }) => isErrorLevel(level),
  "health-findings": ({ level }) => isErrorLevel(level),
  "health-coverage-gaps": ({ rule }) => Arr.contains(UNTESTED, rule),
  "duplication-findings": ({ rule }) => rule === CLONE,
  "duplication-threshold": ({ rule }) => rule === CLONE,
  "security-advisory": () => true,
};

/** @hime5 vpa-fallow.test.fallow-report.gate-names */
const GATE_NAMES = [...Rec.keys(COUNTED), PARTIAL_TYPES, "parse-error", "a-later-gate"];

/** @hime5 vpa-fallow.test.fallow-report.result-arb */
const resultArb = record({
  rule: constantFrom("fallow/unused-file", CLONE, "fallow/refactoring-target", ...UNTESTED),
  level: constantFrom(ABSENT, "error", "warning", "note"),
  file: constantFrom(ABSENT, "src/a.ts", "src/[id]/b.ts"),
  place: constantFrom(ABSENT, LINE, COLUMN),
});

/** @hime5 vpa-fallow.test.fallow-report.gate-arb */
const gateArb = record({
  name: constantFrom(...GATE_NAMES),
  status: constantFrom("fail", "pass"),
  enforced: boolean(),
});

/** @hime5 vpa-fallow.test.fallow-report.diagnostic-arb */
const diagnosticArb = record({
  kind: constantFrom(...UNPARSED, ...IGNORED, ...OTHER_KINDS),
  degrades: constantFrom(ABSENT, "yes", "no"),
});

/** @hime5 vpa-fallow.test.fallow-report.notice-arb */
const noticeArb = record({
  reason: constantFrom(ABSENT, "project-error"),
  actions: subarray(["Fix the project.", "Run it again."]),
  hasActions: boolean(),
});

/** @hime5 vpa-fallow.test.fallow-report.plan-arb */
const planArb = record({
  code: constantFrom(PASSED, FAILED, REFUSED, CRASHED),
  text: constantFrom(WHOLE, "cut result file", "cut report", "no report", "other report"),
  results: array(resultArb, MOST),
  gates: uniqueArray(gateArb, { ...MOST, selector: ({ name }) => name }),
  diagnostics: array(diagnosticArb, MOST),
  notices: array(noticeArb, MOST),
  lines: array(constantFrom("warning", "plain", "blank"), MOST),
});

const written = (value: string): Option.Option<string> =>
  Option.liftPredicate(value, (given) => given !== ABSENT);

/** @hime5 vpa-fallow.test.fallow-report.regions */
const REGIONS: Readonly<Record<string, object>> = {
  [LINE]: { startLine: 3 },
  [COLUMN]: { startLine: 3, startColumn: 5 },
};

const locatedAt = ({ file, place }: Result): object => {
  const artifactLocation = pipe(
    written(file),
    Option.map((path) => ({
      uri: pipe(path, Str.replaceAll("[", "%5B"), Str.replaceAll("]", "%5D")),
    })),
  );
  const region = Rec.get(REGIONS, place);
  if (Option.isNone(artifactLocation) && Option.isNone(region)) {
    return {};
  }
  const physicalLocation = {
    ...Rec.getSomes({ artifactLocation }),
    ...Rec.getSomes({ region }),
  };
  return { locations: [{ physicalLocation }] };
};

const sarifOf = ({ results, notices }: Plan): string =>
  toJson({
    runs: [
      ...pipe(
        results,
        Arr.map((result, index) => ({
          results: [
            {
              ruleId: result.rule,
              message: { text: `result ${String(index)}` },
              ...locatedAt(result),
              ...Rec.getSomes({ level: written(result.level) }),
            },
          ],
        })),
      ),
      {
        results: [],
        invocations: [
          {
            toolExecutionNotifications: pipe(
              notices,
              Arr.map(({ reason, actions, hasActions }, index) => ({
                message: { text: `notice ${String(index)}` },
                properties: {
                  reasonCode: Option.getOrNull(written(reason)),
                  actions: Option.getOrNull(Option.liftPredicate(actions, () => hasActions)),
                },
              })),
            ),
          },
        ],
      },
    ],
  });

const diagnosticsOf = ({ diagnostics }: Plan): readonly object[] =>
  pipe(
    diagnostics,
    Arr.map(({ kind, degrades }, index) => {
      const degradesAnalysis = pipe(
        written(degrades),
        Option.map((answer) => answer === "yes"),
      );
      return {
        path: "src/c.ts",
        kind,
        message: `diagnostic ${String(index)}`,
        ...Rec.getSomes({ degrades_analysis: degradesAnalysis }),
      };
    }),
  );

const reportOf = (plan: Plan): string => {
  const given = Option.liftPredicate(diagnosticsOf(plan), Arr.isReadonlyArrayNonEmpty);
  return toJson({
    gate_outcomes: Rec.fromIterableWith(
      plan.gates,
      ({ name, status, enforced }) => [name, { status, enforced }] as const,
    ),
    ...Rec.getSomes({ workspace_diagnostics: given }),
  });
};

const saidBy = ({ lines }: Plan): string =>
  pipe(
    lines,
    Arr.map((kind, index) => {
      const text = `${kind} ${String(index)}`;
      return { warning: `  0.012s  WARN ${text}`, plain: `  ${text}`, blank: "  " }[kind] ?? text;
    }),
    Arr.join("\n"),
  );

const ranBy = (plan: Plan): Ran => {
  const ran = {
    command: COMMAND,
    code: plan.code,
    sarif: sarifOf(plan),
    report: reportOf(plan),
    said: saidBy(plan),
  };
  const broken: Readonly<Record<string, Partial<Ran>>> = {
    "cut result file": { sarif: `${ran.sarif} {` },
    "cut report": { report: `${ran.report} {` },
    "no report": { report: "" },
    "other report": { report: "{}" },
  };
  return { ...ran, ...broken[plan.text] };
};

const isReadable = ({ code, text }: Plan): boolean =>
  text === WHOLE && Arr.contains([PASSED, FAILED], code);

const failedGates = (plan: Plan): readonly string[] =>
  pipe(
    plan.gates,
    Arr.filter(({ status, enforced }) => status === "fail" && enforced),
    Arr.map(({ name }) => name),
  );

const countsAt =
  (result: Result) =>
  (gate: string): boolean =>
    pipe(
      Rec.get(COUNTED, gate),
      Option.exists((isCounted) => isCounted(result)),
    );

const textOf = ({ rule, file, line, column, message }: Finding): string =>
  Arr.join([rule, file, String(line), String(column), message], " | ");

/** @hime5 vpa-fallow.test.fallow-report.place-texts */
const PLACE_TEXTS: Readonly<Record<string, string>> = {
  [ABSENT]: "undefined | undefined",
  [LINE]: "3 | undefined",
  [COLUMN]: "3 | 5",
};

const reportedText = (
  { rule, file, place }: Pick<Result, "file" | "place" | "rule">,
  message: string,
): string => {
  const path = pipe(
    written(file),
    Option.getOrElse(() => "."),
  );
  return Arr.join([rule, path, String(PLACE_TEXTS[place]), message], " | ");
};

const noteText = (rule: string, message: string, file = ABSENT): string =>
  reportedText({ rule, file, place: ABSENT }, message);

const sorted = (texts: readonly string[]): readonly string[] =>
  pipe(
    Arr.dedupe(texts),
    Arr.sortWith((text) => text, Order.String),
  );

const expectedResults = (plan: Plan): readonly string[] => {
  const failed = failedGates(plan);
  return pipe(
    plan.results,
    Arr.map((result, index) => ({ result, message: `result ${String(index)}` })),
    Arr.filter(
      ({ result }) => isErrorLevel(result.level) || pipe(failed, Arr.some(countsAt(result))),
    ),
    Arr.map(({ result, message }) => reportedText(result, message)),
    sorted,
  );
};

const unseenDiagnostics = ({ diagnostics }: Plan): readonly string[] =>
  pipe(
    diagnostics,
    Arr.map(({ kind, degrades }, index) => ({
      kind,
      isUnseen: kind !== NO_SOURCES && (degrades === "yes" || Arr.contains(IGNORED, kind)),
      isUnparsed: Arr.contains(UNPARSED, kind),
      message: `diagnostic ${String(index)}`,
    })),
    Arr.filter(({ isUnseen }) => isUnseen),
    Arr.map(({ kind, message }) => noteText(kind, message, "src/c.ts")),
  );

const unparsedFiles = (plan: Plan): readonly string[] => {
  if (!Arr.contains(failedGates(plan), "parse-error")) {
    return [];
  }
  return pipe(
    plan.diagnostics,
    Arr.map(({ kind }, index) => ({ kind, message: `diagnostic ${String(index)}` })),
    Arr.filter(({ kind }) => Arr.contains(UNPARSED, kind)),
    Arr.map(({ kind, message }) => noteText(kind, message, "src/c.ts")),
  );
};

const partialTypes = (plan: Plan): readonly string[] => {
  if (!Arr.contains(failedGates(plan), PARTIAL_TYPES)) {
    return [];
  }
  return pipe(
    plan.notices,
    Arr.map(({ reason, actions, hasActions }, index) => {
      const rule = pipe(
        written(reason),
        Option.getOrElse(() => "partial-analysis"),
      );
      const said = pipe(
        actions,
        Arr.filter(() => hasActions),
        Arr.prepend(`notice ${String(index)}`),
      );
      return noteText(rule, Arr.join(said, " "));
    }),
  );
};

const linesOf =
  (wanted: string) =>
  ({ lines }: Plan): readonly string[] =>
    pipe(
      lines,
      Arr.map((kind, index) => ({ kind, text: `${kind} ${String(index)}` })),
      Arr.filter(({ kind }) => kind === wanted),
      Arr.map(({ text }) => text),
    );

const expectedUnseen = (plan: Plan): readonly string[] =>
  sorted([
    ...unseenDiagnostics(plan),
    ...unparsedFiles(plan),
    ...partialTypes(plan),
    ...pipe(
      linesOf("warning")(plan),
      Arr.map((text) => noteText("warning", text)),
    ),
  ]);

const hasEvidence =
  (plan: Plan) =>
  (gate: string): boolean =>
    pipe(
      plan.results,
      Arr.some((result) => countsAt(result)(gate)),
    ) ||
    (gate === PARTIAL_TYPES && Arr.isReadonlyArrayNonEmpty(plan.notices)) ||
    (gate === "parse-error" && Arr.isReadonlyArrayNonEmpty(unparsedFiles(plan)));

const expectedNames = (plan: Plan): readonly string[] => {
  const plain = linesOf("plain")(plan);
  const failed = failedGates(plan);
  const isExplained = hasEvidence(plan);
  if (plan.code === FAILED && Arr.isReadonlyArrayEmpty(failed)) {
    return [noteText("exit-code", Arr.join([`${COMMAND} failed at no gate.`, ...plain], " "))];
  }
  return pipe(
    failed,
    Arr.filter((gate) => !isExplained(gate)),
    Arr.map((gate) =>
      noteText(gate, Arr.join([`${COMMAND} failed at the gate ${gate}.`, ...plain], " ")),
    ),
    sorted,
  );
};

const isName = ({ rule }: Finding): boolean => Arr.contains(["exit-code", ...GATE_NAMES], rule);

const textsOf = (findings: readonly Finding[]): readonly string[] =>
  sorted(pipe(findings, Arr.map(textOf)));

const readAs =
  (view: (read: Read) => unknown) =>
  (plan: Plan): unknown =>
    pipe(readRan(ranBy(plan)), Option.match({ onNone: () => NOTHING, onSome: view }));

const owed =
  (expected: (plan: Plan) => unknown) =>
  (plan: Plan): unknown => {
    if (isReadable(plan)) {
      return expected(plan);
    }
    return NOTHING;
  };

/** @hime5 vpa-fallow.test.fallow-report.driver */
type Driver = (plan: Plan, observe: (checkpoint: string, value: unknown) => void) => Promise<void>;

/** @hime5 vpa-fallow.test.fallow-report.read-checkpoint */
const READ = "read";

const observed =
  (read: (plan: Plan) => unknown): Driver =>
  (plan, observe) =>
    Effect.sync(() => read(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(READ, value);
        }),
      ),
      Effect.runPromise,
    );

const valueIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.head,
    Option.getOrElse(() => "nothing observed"),
  );

const casesOf = (plans: Readonly<Record<string, Partial<Plan>>>): readonly Case[] =>
  pipe(
    Rec.toEntries(plans),
    Arr.map(([name, plan]) => ({ name, plan: { text: WHOLE, ...plan } })),
  );

const failing = (name: string): readonly Gate[] => [{ name, status: "fail", enforced: true }];

const historiesOf = (cases: readonly Case[]): GeneratedHistories<Plan> => ({
  arbitrary: planArb,
  runs: RUNS,
  fixedSeeds: FIXED_SEEDS,
  states: pipe(
    cases,
    Arr.map(({ name }) => name),
  ),
  constructed: pipe(
    cases,
    Arr.map(({ name, plan }) => ({
      name,
      enters: [name],
      build: (generated: Plan): Plan => ({ ...generated, ...plan }),
    })),
  ),
});

const reachedAmong =
  (cases: readonly Case[]) =>
  (given: Plan): readonly string[] =>
    pipe(
      cases,
      Arr.filter(({ plan }) => Equal.equals({ ...given, ...plan }, given)),
      Arr.map(({ name }) => name),
    );

const clone = (level: string): Result => ({
  rule: CLONE,
  level,
  file: "src/[id]/b.ts",
  place: COLUMN,
});

/** @hime5 vpa-fallow.test.fallow-report.gaps */
const GAPS = pipe(
  UNTESTED,
  Arr.map((rule): Result => ({ rule, level: "warning", file: "src/a.ts", place: LINE })),
);

/** @hime5 vpa-fallow.test.fallow-report.results-law */
const RESULTS_LAW = "every result that fails a run is reported at its own path";

/** @hime5 vpa-fallow.test.fallow-report.result-cases */
const RESULT_CASES = casesOf({
  "a clone at its gate": {
    code: FAILED,
    results: [clone("warning")],
    gates: failing("duplication-findings"),
  },
  "a clone at the gate of candidates": {
    code: FAILED,
    results: [clone("note")],
    gates: failing("security-advisory"),
  },
  "advice beside a failure": {
    code: FAILED,
    results: [clone("warning"), clone("error")],
    gates: failing("error-severity-findings"),
  },
  "code without tests at its gate": {
    code: FAILED,
    results: [...GAPS, clone("warning")],
    gates: failing("health-coverage-gaps"),
  },
  "code without tests while the rule is off": { code: PASSED, results: GAPS, gates: [] },
  "a result without a level": { code: PASSED, results: [clone(ABSENT)], gates: [] },
});

oracleProperty({
  id: "vpa-fallow.fallow-report.results",
  owns: [
    "src/fallow-report.ts#readRan",
    "src/fallow-report.ts#foundIn",
    "src/fallow-report.ts#failingResults",
    "src/fallow-report.ts#failsAt",
    "src/fallow-report.ts#isError",
    "src/fallow-report.ts#isClone",
    "src/fallow-report.ts#isUntested",
    "src/fallow-report.ts#FAILING_RESULTS",
    "src/fallow-report.ts#findingOf",
    "src/fallow-report.ts#physicalOf",
    "src/fallow-report.ts#pathOf",
  ],
  law: {
    statement:
      "The results of a readable run are those of error level and those that a failed and enforced gate counts, each with its rule, message, line and column, and with the path that Git lists.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: historiesOf(RESULT_CASES),
  reached: reachedAmong(RESULT_CASES),
  model: owed(expectedResults),
  driver: observed(readAs(({ results }) => textsOf(results))),
  check: (_plan, observations, expected) =>
    differs(READ, RESULTS_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "loses the clones",
      law: RESULTS_LAW,
      history: { constructed: "a clone at its gate" },
      corrupt: (): readonly Observation[] => [{ checkpoint: READ, value: [] }],
    },
  ],
});

/** @hime5 vpa-fallow.test.fallow-report.unseen-law */
const UNSEEN_LAW = "everything that fallow did not look at or ignored is reported";

/** @hime5 vpa-fallow.test.fallow-report.unseen-cases */
const UNSEEN_CASES = casesOf({
  "an unparsed file in a passing run": {
    code: PASSED,
    gates: [],
    diagnostics: [{ kind: "source-parse-degraded", degrades: "yes" }],
  },
  "an unparsed file at its gate": {
    code: FAILED,
    gates: failing("parse-error"),
    diagnostics: [{ kind: "source-nesting-too-deep", degrades: ABSENT }],
  },
  "a file excluded by default": {
    code: PASSED,
    diagnostics: [{ kind: "excluded-by-default-ignore", degrades: "no" }],
  },
  "a run without sources": { code: PASSED, diagnostics: [{ kind: NO_SOURCES, degrades: "yes" }] },
  "a partial analysis of types": {
    code: FAILED,
    gates: failing(PARTIAL_TYPES),
    notices: [
      { reason: ABSENT, actions: ["Fix the project.", "Run it again."], hasActions: true },
      { reason: "project-error", actions: [], hasActions: false },
    ],
  },
  "a warning of the log": { code: PASSED, lines: ["warning", "plain", "blank"] },
});

oracleProperty({
  id: "vpa-fallow.fallow-report.unseen",
  owns: [
    "src/fallow-report.ts#notesOf",
    "src/fallow-report.ts#isUnseen",
    "src/fallow-report.ts#noteOfDiagnostic",
    "src/fallow-report.ts#noteOfNotification",
    "src/fallow-report.ts#noteAs",
    "src/fallow-report.ts#FAILING_NOTES",
    "src/fallow-report.ts#saidLines",
  ],
  law: {
    statement:
      "The notes of a readable run hold each diagnostic that degrades the analysis or names an ignored input, each notification of a failed analysis of types, each file that failed the gate of parse errors and each warning of the log, and no other line of the log.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: historiesOf(UNSEEN_CASES),
  reached: reachedAmong(UNSEEN_CASES),
  model: owed(expectedUnseen),
  driver: observed(
    readAs(({ notes }) => {
      const unnamed = pipe(notes, Arr.filter(Predicate.not(isName)));
      return textsOf(unnamed);
    }),
  ),
  check: (_plan, observations, expected) =>
    differs(READ, UNSEEN_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "passes over an unparsed file",
      law: UNSEEN_LAW,
      history: { constructed: "an unparsed file in a passing run" },
      corrupt: (): readonly Observation[] => [{ checkpoint: READ, value: [] }],
    },
  ],
});

/** @hime5 vpa-fallow.test.fallow-report.names-law */
const NAMES_LAW = "a failed run without evidence is named";

/** @hime5 vpa-fallow.test.fallow-report.name-cases */
const NAME_CASES = casesOf({
  "a gate without evidence": {
    code: FAILED,
    results: [clone("warning")],
    gates: failing("error-severity-findings"),
    lines: ["plain", "warning"],
  },
  "a gate with evidence": {
    code: FAILED,
    results: [clone("warning")],
    gates: failing("duplication-threshold"),
  },
  "a failure at no gate": { code: FAILED, gates: [], lines: ["plain"] },
  "a pass at no gate": { code: PASSED, gates: [], lines: ["plain"] },
});

oracleProperty({
  id: "vpa-fallow.fallow-report.names",
  owns: [
    "src/fallow-report.ts#notesOf",
    "src/fallow-report.ts#gateNotes",
    "src/fallow-report.ts#exitNotes",
    "src/fallow-report.ts#saidLines",
  ],
  law: {
    statement:
      "Each failed and enforced gate that neither a result nor a note explains is a note under its name, and a run that ends with 1 at no gate is one note, both with what fallow said outside its log. No other run has such a note.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: historiesOf(NAME_CASES),
  reached: reachedAmong(NAME_CASES),
  model: owed(expectedNames),
  driver: observed(readAs(({ notes }) => textsOf(pipe(notes, Arr.filter(isName))))),
  check: (_plan, observations, expected) =>
    differs(READ, NAMES_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "passes a failed run",
      law: NAMES_LAW,
      history: { constructed: "a failure at no gate" },
      corrupt: (): readonly Observation[] => [{ checkpoint: READ, value: [] }],
    },
  ],
});

/** @hime5 vpa-fallow.test.fallow-report.readable-law */
const READABLE_LAW = "a run without a readable report is no report";

/** @hime5 vpa-fallow.test.fallow-report.readable-cases */
const READABLE_CASES = casesOf({
  "a passed run": { code: PASSED },
  "a failed run": { code: FAILED },
  "a refused config": { code: REFUSED },
  "a crash": { code: CRASHED },
  "a cut result file": { code: PASSED, text: "cut result file" },
  "a cut report": { code: PASSED, text: "cut report" },
  "a missing report": { code: FAILED, text: "no report" },
  "a report of another shape": { code: PASSED, text: "other report" },
  "nothing to analyze": { code: PASSED, diagnostics: [{ kind: NO_SOURCES, degrades: ABSENT }] },
});

oracleProperty({
  id: "vpa-fallow.fallow-report.readable",
  owns: ["src/fallow-report.ts#readRan", "src/fallow-report.ts#foundIn"],
  law: {
    statement:
      "A run is read only when it ended with 0 or 1 and both of its texts decode, and the reading says whether fallow analyzed any source file.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: historiesOf(READABLE_CASES),
  reached: reachedAmong(READABLE_CASES),
  model: owed(
    ({ diagnostics }) =>
      !pipe(
        diagnostics,
        Arr.some(({ kind }) => kind === NO_SOURCES),
      ),
  ),
  driver: observed(readAs(({ hasSources }) => hasSources)),
  check: (_plan, observations, expected) =>
    differs(READ, READABLE_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "reads a refused config as a pass",
      law: READABLE_LAW,
      history: { constructed: "a refused config" },
      corrupt: (): readonly Observation[] => [{ checkpoint: READ, value: true }],
    },
  ],
});
