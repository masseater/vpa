import { toJson } from "@r_masseater/quinvaro";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { GeneratedHistories, Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Equal, Option, Order, Predicate, Record as Rec, pipe } from "effect";
import {
  array,
  boolean,
  constant,
  constantFrom,
  nat,
  oneof,
  record,
  subarray,
  uniqueArray,
} from "fast-check";

import { readRan } from "./fallow-report.ts";
import type { Ran, Read } from "./fallow-report.ts";

type Finding = Read["results"][number];

/** @hime5 vpa-fallow.test.fallow-report.given-result */
interface GivenResult {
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

/** @hime5 vpa-fallow.test.fallow-report.limit */
interface Limit {
  readonly index: number;
  readonly dimension: string;
  readonly status: string;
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
  readonly args: readonly string[];
  readonly entries: string;
  readonly results: readonly GivenResult[];
  readonly gates: readonly Gate[];
  readonly kinds: readonly string[];
  readonly limits: readonly Limit[];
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
  "At most three results, limits, notifications and lines in one run, and the gates, levels and kinds of notices that fallow 3.59 writes.";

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

/** @hime5 vpa-fallow.test.fallow-report.part */
const PART = ["--skip-analyses", "health"];

/** @hime5 vpa-fallow.test.fallow-report.every-file */
const EVERY_FILE = ["dead-code", "--no-production"];

/** @hime5 vpa-fallow.test.fallow-report.entry-points */
const ENTRY_POINTS = { total: 7 };

/** @hime5 vpa-fallow.test.fallow-report.entries */
const ENTRIES: Readonly<Record<string, object>> = {
  "of the run": { entry_points: ENTRY_POINTS },
  "of its dead-code part": { check: { entry_points: ENTRY_POINTS } },
  "of no part": { check: {} },
};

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

/** @hime5 vpa-fallow.test.fallow-report.unseen-kinds */
const UNSEEN_KINDS = [
  ...UNPARSED,
  "excluded-by-default-ignore",
  "skipped-large-file",
  "unknown-security-category",
  "a-later-kind",
];

/** @hime5 vpa-fallow.test.fallow-report.harmless-kinds */
const HARMLESS_KINDS = [
  "boundaries-not-configured",
  "client-server-leak-no-client-roots",
  "coverage-auto-detected",
  "nested-project-root",
  "public-package-candidate",
  "rule-packs-not-configured",
];

/** @hime5 vpa-fallow.test.fallow-report.idle-kinds */
const IDLE_KINDS = [
  "circular-dependencies-allow-unmatched",
  "duplication-ignore-unmatched",
  "entry-pattern-redundant",
  "health-ignore-unmatched",
  "ignore-dependencies-entry-redundant",
  "ignore-dependencies-glob-unmatched",
  "ignore-exports-file-unmatched",
  "ignore-exports-name-unmatched",
  "ignore-findings-pattern-unmatched",
  "ignore-patterns-entry-redundant",
  "override-files-unmatched",
  "override-rule-ineffective",
];

/** @hime5 vpa-fallow.test.fallow-report.kinds */
const KINDS = [NO_SOURCES, ...UNSEEN_KINDS, ...HARMLESS_KINDS, ...IDLE_KINDS];

/** @hime5 vpa-fallow.test.fallow-report.about-classes */
const ABOUT_CLASSES = ["usedClassMembers", "ignoreDecorators"];

const isErrorLevel = (level: string): boolean => level === "error" || level === ABSENT;

/** @hime5 vpa-fallow.test.fallow-report.counted */
const COUNTED: Readonly<Record<string, (result: GivenResult) => boolean>> = {
  "error-severity-findings": ({ level }) => isErrorLevel(level),
  "health-findings": ({ level }) => isErrorLevel(level),
  "health-coverage-gaps": ({ rule }) => Arr.contains(UNTESTED, rule),
  "duplication-findings": ({ rule }) => rule === CLONE,
  "duplication-threshold": ({ rule }) => rule === CLONE,
  "security-advisory": () => true,
};

/** @hime5 vpa-fallow.test.fallow-report.gate-names */
const GATE_NAMES = [...Rec.keys(COUNTED), PARTIAL_TYPES, "parse-error", "a-later-gate"];

/** @hime5 vpa-fallow.test.fallow-report.other-shape */
interface OtherShape {
  readonly part: "report" | "sarif";
  readonly shape: object;
}

const resultWith = (fields: object): OtherShape => ({
  part: "sarif",
  shape: { runs: [{ results: [{ ruleId: CLONE, message: { text: "result" }, ...fields }] }] },
});

/** @hime5 vpa-fallow.test.fallow-report.other-shapes */
const OTHER_SHAPES: Readonly<Record<string, OtherShape>> = {
  "a result file without runs": { part: "sarif", shape: {} },
  "a result without a text": resultWith({ message: {} }),
  "a result at a file without a path": resultWith({
    locations: [{ physicalLocation: { artifactLocation: {} } }],
  }),
  "a result at a place of another shape": resultWith({
    locations: [{ physicalLocation: "src/a.ts" }],
  }),
  "notifications of another shape": {
    part: "sarif",
    shape: { runs: [{ results: [], invocations: [{ toolExecutionNotifications: "none" }] }] },
  },
  "a report without gates": { part: "report", shape: {} },
  "entry points without a number": {
    part: "report",
    shape: { gate_outcomes: {}, entry_points: {} },
  },
};

/** @hime5 vpa-fallow.test.fallow-report.broken */
const BROKEN = ["cut result file", "cut report", "no report", ...Rec.keys(OTHER_SHAPES)];

/** @hime5 vpa-fallow.test.fallow-report.mostly */
const MOSTLY = 4;

/** @hime5 vpa-fallow.test.fallow-report.seldom */
const SELDOM = 1;

/** @hime5 vpa-fallow.test.fallow-report.result-arb */
const resultArb = record({
  rule: constantFrom("fallow/unused-file", CLONE, "fallow/refactoring-target", ...UNTESTED),
  level: constantFrom(ABSENT, "error", "warning", "note"),
  file: constantFrom(ABSENT, "src/a.ts", "src/[id]/b.ts", "src/日本 100%5B.ts"),
  place: constantFrom(ABSENT, LINE, COLUMN),
});

/** @hime5 vpa-fallow.test.fallow-report.gate-arb */
const gateArb = record({
  name: constantFrom(...GATE_NAMES),
  status: constantFrom("fail", "pass"),
  enforced: boolean(),
});

/** @hime5 vpa-fallow.test.fallow-report.last-limit */
const LAST_LIMIT = { max: 1 };

/** @hime5 vpa-fallow.test.fallow-report.limit-arb */
const limitArb = record({
  index: nat(LAST_LIMIT),
  dimension: constantFrom("complexity", "crap"),
  status: constantFrom("active", "insufficient", "no_match", "stale"),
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
  text: oneof(
    { weight: MOSTLY, arbitrary: constant(WHOLE) },
    { weight: SELDOM, arbitrary: constantFrom(...BROKEN) },
  ),
  args: constantFrom(PART, EVERY_FILE),
  entries: constantFrom(ABSENT, ...Rec.keys(ENTRIES)),
  results: array(resultArb, MOST),
  gates: uniqueArray(gateArb, { ...MOST, selector: ({ name }) => name }),
  kinds: array(constantFrom(...KINDS), { maxLength: KINDS.length }),
  limits: array(limitArb, MOST),
  notices: array(noticeArb, MOST),
  lines: array(constantFrom("warning", ...ABOUT_CLASSES, "plain", "blank"), MOST),
});

const written = (value: string): Option.Option<string> =>
  Option.liftPredicate(value, (given) => given !== ABSENT);

/** @hime5 vpa-fallow.test.fallow-report.regions */
const REGIONS: Readonly<Record<string, object>> = {
  [LINE]: { startLine: 3 },
  [COLUMN]: { startLine: 3, startColumn: 5 },
};

const locatedAt = ({ file, place }: GivenResult): object => {
  const artifactLocation = pipe(
    written(file),
    Option.map((path) => ({ uri: encodeURI(path) })),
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

const writtenList = (list: readonly object[]): Option.Option<readonly object[]> =>
  Option.liftPredicate(list, Arr.isReadonlyArrayNonEmpty);

const reportOf = ({ gates, kinds, limits, entries }: Plan): string => {
  const notices = pipe(
    kinds,
    Arr.map((kind, index) => ({
      path: "src/c.ts",
      kind,
      message: `notice ${String(index)}`,
      pattern: `pattern ${String(index)}`,
    })),
  );
  const rows = pipe(
    limits,
    Arr.map(({ index, dimension, status }) => ({ override_index: index, dimension, status })),
  );
  return toJson({
    gate_outcomes: Rec.fromIterableWith(
      gates,
      ({ name, status, enforced }) => [name, { status, enforced }] as const,
    ),
    ...Rec.getSomes({
      workspace_diagnostics: writtenList(notices),
      threshold_overrides: writtenList(rows),
    }),
    ...ENTRIES[entries],
  });
};

const isWarning = (line: string): boolean => Arr.contains(["warning", ...ABOUT_CLASSES], line);

const saidBy = ({ lines }: Plan): string =>
  pipe(
    lines,
    Arr.map((kind, index) => {
      const text = `${kind} ${String(index)}`;
      if (isWarning(kind)) {
        return `  0.012s  WARN ${text}`;
      }
      return { plain: `  ${text}`, blank: "  " }[kind] ?? text;
    }),
    Arr.join("\n"),
  );

const ranBy = (plan: Plan): Ran => {
  const ran = {
    args: plan.args,
    code: plan.code,
    sarif: sarifOf(plan),
    report: reportOf(plan),
    said: saidBy(plan),
  };
  const broken: Readonly<Record<string, Partial<Ran>>> = {
    "cut result file": { sarif: `${ran.sarif} {` },
    "cut report": { report: `${ran.report} {` },
    "no report": { report: "" },
  };
  const reshaped = pipe(
    Rec.get(OTHER_SHAPES, plan.text),
    Option.map(({ part, shape }) => ({ [part]: toJson(shape) })),
    Option.getOrElse(() => ({})),
  );
  return { ...ran, ...broken[plan.text], ...reshaped };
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
  (result: GivenResult) =>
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
  { rule, file, place }: Pick<GivenResult, "file" | "place" | "rule">,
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

/** @hime5 vpa-fallow.test.fallow-report.told */
interface Told {
  readonly kind: string;
  readonly index: string;
}

const toldAmong =
  (wanted: readonly string[]) =>
  ({ kinds }: Plan): readonly Told[] =>
    pipe(
      kinds,
      Arr.map((kind, index) => ({ kind, index: String(index) })),
      Arr.filter(({ kind }) => Arr.contains(wanted, kind)),
    );

const unseenNotices = (plan: Plan): readonly string[] =>
  pipe(
    toldAmong(UNSEEN_KINDS)(plan),
    Arr.map(({ kind, index }) => noteText(kind, `notice ${index}`, "src/c.ts")),
  );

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
  (...wanted: readonly string[]) =>
  ({ lines }: Plan): readonly string[] =>
    pipe(
      lines,
      Arr.map((kind, index) => ({ kind, text: `${kind} ${String(index)}` })),
      Arr.filter(({ kind }) => Arr.contains(wanted, kind)),
      Arr.map(({ text }) => text),
    );

const warnings = (plan: Plan): readonly string[] => {
  if (plan.args === EVERY_FILE) {
    return linesOf("warning", ...ABOUT_CLASSES)(plan);
  }
  return linesOf("warning")(plan);
};

const expectedUnseen = (plan: Plan): readonly string[] =>
  sorted([
    ...unseenNotices(plan),
    ...partialTypes(plan),
    ...pipe(
      warnings(plan),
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
    (gate === "parse-error" && Arr.isReadonlyArrayNonEmpty(toldAmong(UNPARSED)(plan)));

const expectedNames = (plan: Plan): readonly string[] => {
  const plain = linesOf("plain")(plan);
  const command = Arr.join(["fallow", ...plan.args], " ");
  const failed = failedGates(plan);
  const isExplained = hasEvidence(plan);
  if (plan.code === FAILED && Arr.isReadonlyArrayEmpty(failed)) {
    return [noteText("exit-code", Arr.join([`${command} failed at no gate.`, ...plain], " "))];
  }
  return pipe(
    failed,
    Arr.filter((gate) => !isExplained(gate)),
    Arr.map((gate) =>
      noteText(gate, Arr.join([`${command} failed at the gate ${gate}.`, ...plain], " ")),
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

const clone = (level: string): GivenResult => ({
  rule: CLONE,
  level,
  file: "src/[id]/b.ts",
  place: COLUMN,
});

/** @hime5 vpa-fallow.test.fallow-report.gaps */
const GAPS = pipe(
  UNTESTED,
  Arr.map((rule): GivenResult => ({ rule, level: "warning", file: "src/a.ts", place: LINE })),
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
    "src/read-report/fallow-report.ts#readRan",
    "src/read-report/fallow-report.ts#foundIn",
    "src/read-report/fallow-report.ts#failingResults",
    "src/read-report/fallow-report.ts#failsAt",
    "src/read-report/fallow-report.ts#isError",
    "src/read-report/fallow-report.ts#isClone",
    "src/read-report/fallow-report.ts#isUntested",
    "src/read-report/fallow-report.ts#FAILING_RESULTS",
    "src/read-report/fallow-report.ts#findingOf",
    "src/read-report/fallow-report.ts#physicalOf",
    "src/read-report/fallow-report.ts#pathOf",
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
    kinds: ["source-parse-degraded"],
  },
  "an unparsed file at its gate": {
    code: FAILED,
    gates: failing("parse-error"),
    kinds: ["source-nesting-too-deep"],
  },
  "notices of what fallow did not look at": { code: PASSED, kinds: UNSEEN_KINDS },
  "notices that say nothing about it": { code: PASSED, kinds: [...HARMLESS_KINDS, ...IDLE_KINDS] },
  "a run without sources": { code: PASSED, kinds: [NO_SOURCES] },
  "a partial analysis of types": {
    code: FAILED,
    gates: failing(PARTIAL_TYPES),
    notices: [
      { reason: ABSENT, actions: ["Fix the project.", "Run it again."], hasActions: true },
      { reason: "project-error", actions: [], hasActions: false },
    ],
  },
  "a warning of the log": { code: PASSED, lines: ["warning", "plain", "blank"] },
  "warnings about classes from every file": {
    code: PASSED,
    args: EVERY_FILE,
    lines: ABOUT_CLASSES,
  },
  "warnings about classes from a part": { code: PASSED, args: PART, lines: ABOUT_CLASSES },
});

oracleProperty({
  id: "vpa-fallow.fallow-report.unseen",
  owns: [
    "src/read-report/fallow-report.ts#notesOf",
    "src/read-report/fallow-report.ts#holdsAfter",
    "src/read-report/fallow-report.ts#noteOfNotification",
    "src/read-report/fallow-report.ts#noteAs",
    "src/read-report/fallow-report.ts#FAILING_NOTES",
    "src/read-report/fallow-report.ts#saidLines",
    "src/read-report/fallow-notices.ts#unseenInputs",
    "src/read-report/fallow-notices.ts#noteOfDiagnostic",
  ],
  law: {
    statement:
      "The notes of a readable run hold each notice of a kind that the tool does not know as harmless or as a setting without effect, each notification of a failed analysis of types and each warning of the log, and no other line of the log. A warning about class members or decorators counts only from the run over every file.",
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

/** @hime5 vpa-fallow.test.fallow-report.idle-law */
const IDLE_LAW = "every setting that fallow calls without effect is kept";

/** @hime5 vpa-fallow.test.fallow-report.idle-cases */
const IDLE_CASES = casesOf({
  "settings without effect": { code: PASSED, kinds: IDLE_KINDS },
  "notices about something else": {
    code: PASSED,
    kinds: [NO_SOURCES, ...HARMLESS_KINDS, ...UNSEEN_KINDS],
  },
  "limits that no unit needs": {
    code: PASSED,
    limits: [
      { index: 0, dimension: "complexity", status: "stale" },
      { index: 0, dimension: "complexity", status: "no_match" },
      { index: 1, dimension: "crap", status: "no_match" },
    ],
  },
  "limits that one of two units needs": {
    code: PASSED,
    limits: [
      { index: 0, dimension: "complexity", status: "stale" },
      { index: 0, dimension: "complexity", status: "active" },
      { index: 1, dimension: "complexity", status: "insufficient" },
    ],
  },
  "limits of one dimension without effect": {
    code: PASSED,
    limits: [
      { index: 0, dimension: "complexity", status: "active" },
      { index: 0, dimension: "crap", status: "stale" },
    ],
  },
});

const inOrder = (texts: readonly string[]): readonly string[] =>
  pipe(
    texts,
    Arr.sortWith((text) => text, Order.String),
  );

const isNeededBy =
  ({ index, dimension }: Limit) =>
  (other: Limit): boolean =>
    other.index === index &&
    other.dimension === dimension &&
    !Arr.contains(["no_match", "stale"], other.status);

const expectedIdle = (plan: Plan): unknown => ({
  settings: pipe(
    toldAmong(IDLE_KINDS)(plan),
    Arr.map(({ kind, index }) => `${kind} | notice ${index} | pattern ${index}`),
    inOrder,
  ),
  limits: pipe(
    plan.limits,
    Arr.filter((limit) => !pipe(plan.limits, Arr.some(isNeededBy(limit)))),
    Arr.map(({ index, dimension }) => `${String(index)} ${dimension}`),
    sorted,
  ),
});

const idleIn = ({ idle, idleLimits }: Read): unknown => ({
  settings: pipe(
    idle,
    Arr.map(({ kind, message, pattern }) => `${kind} | ${message} | ${String(pattern)}`),
    inOrder,
  ),
  limits: pipe(
    idleLimits,
    Arr.map(({ override_index, dimension }) => `${String(override_index)} ${dimension}`),
    inOrder,
  ),
});

oracleProperty({
  id: "vpa-fallow.fallow-report.idle",
  owns: [
    "src/read-report/fallow-report.ts#readRan",
    "src/read-report/fallow-notices.ts#idleSettings",
    "src/read-report/fallow-notices.ts#idleThresholds",
    "src/read-report/fallow-notices.ts#limitsOf",
  ],
  law: {
    statement:
      "The idle settings of a readable run are its notices of a setting without effect, each once with its text and pattern, and one entry for each dimension in which no unit needs the limits of a threshold override.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: historiesOf(IDLE_CASES),
  reached: reachedAmong(IDLE_CASES),
  model: owed(expectedIdle),
  driver: observed(readAs(idleIn)),
  check: (_plan, observations, expected) =>
    differs(READ, IDLE_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "drops the settings without effect",
      law: IDLE_LAW,
      history: { constructed: "settings without effect" },
      corrupt: (): readonly Observation[] => [
        { checkpoint: READ, value: { settings: [], limits: [] } },
      ],
    },
  ],
});

/** @hime5 vpa-fallow.test.fallow-report.answer-law */
const ANSWER_LAW = "the answer of a run holds everything that a setting can change in it";

/** @hime5 vpa-fallow.test.fallow-report.answer-cases */
const ANSWER_CASES = casesOf({
  "advice alone": { code: PASSED, gates: [], results: [clone("note")] },
  "the entry points of the run": { code: PASSED, entries: "of the run" },
  "the entry points of a part of the run": { code: PASSED, entries: "of its dead-code part" },
  "a run without entry points": { code: PASSED, entries: "of no part" },
});

const expectedAnswer = ({ args, results, entries }: Plan): unknown => ({
  args,
  results: pipe(
    results,
    Arr.map(({ rule }, index) => `${rule} | result ${String(index)}`),
  ),
  hasEntryPoints: Arr.contains(["of the run", "of its dead-code part"], entries),
});

const answerIn = ({ args, answer }: Read): unknown => ({
  args,
  results: pipe(
    answer.results,
    Arr.map(({ ruleId, message }) => `${ruleId} | ${message.text}`),
  ),
  hasEntryPoints: Option.contains(answer.entryPoints, ENTRY_POINTS.total),
});

oracleProperty({
  id: "vpa-fallow.fallow-report.answer",
  owns: ["src/read-report/fallow-report.ts#readRan", "src/read-report/fallow-report.ts#answerIn"],
  law: {
    statement:
      "The answer of a readable run goes with the arguments that ask for it again and holds each of its results, also advice that fails nothing, and the number of entry points that the run or its dead-code part tells.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: historiesOf(ANSWER_CASES),
  reached: reachedAmong(ANSWER_CASES),
  model: owed(expectedAnswer),
  driver: observed(readAs(answerIn)),
  check: (_plan, observations, expected) =>
    differs(READ, ANSWER_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "leaves out advice",
      law: ANSWER_LAW,
      history: { constructed: "advice alone" },
      corrupt: (): readonly Observation[] => [
        { checkpoint: READ, value: { results: [], hasEntryPoints: false } },
      ],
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
    "src/read-report/fallow-report.ts#notesOf",
    "src/read-report/fallow-report.ts#gateNotes",
    "src/read-report/fallow-report.ts#exitNotes",
    "src/read-report/fallow-report.ts#saidLines",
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
  "nothing to analyze": { code: PASSED, kinds: [NO_SOURCES] },
  ...Rec.fromIterableWith(
    Rec.keys(OTHER_SHAPES),
    (name) => [name, { code: PASSED, text: name }] as const,
  ),
});

oracleProperty({
  id: "vpa-fallow.fallow-report.readable",
  owns: ["src/read-report/fallow-report.ts#readRan", "src/read-report/fallow-report.ts#foundIn"],
  law: {
    statement:
      "A run is read only when it ended with 0 or 1 and both of its texts decode, and the reading says whether fallow analyzed any source file.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: historiesOf(READABLE_CASES),
  reached: reachedAmong(READABLE_CASES),
  model: owed(({ kinds }) => !Arr.contains(kinds, NO_SOURCES)),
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
