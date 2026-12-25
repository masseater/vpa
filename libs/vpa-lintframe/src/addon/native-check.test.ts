import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { checkNative } from "./native-check.ts";

type Check = Parameters<ReturnType<typeof checkNative>>[0][number];

type Addon = Check["rule"]["native"]["addon"];

type Finding = Effect.Success<ReturnType<ReturnType<typeof checkNative>>>[number];

/** @hime5 vpa-lintframe.test.native-check.asked */
interface Asked {
  readonly addon: string;
  readonly name: string;
  readonly word: string;
}

/** @hime5 vpa-lintframe.test.native-check.plan */
interface Plan {
  readonly texts: readonly string[];
  readonly asked: readonly Asked[];
}

/** @hime5 vpa-lintframe.test.native-check.law */
const LAW = "each rule reports under its own id what it finds, in the order of the rules";

/** @hime5 vpa-lintframe.test.native-check.calls-law */
const CALLS_LAW = "rules of one addon that follow each other share one call";

/** @hime5 vpa-lintframe.test.native-check.findings */
const FINDINGS = "findings";

/** @hime5 vpa-lintframe.test.native-check.calls */
const CALLS = "calls";

/** @hime5 vpa-lintframe.test.native-check.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.native-check.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.native-check.most-texts */
const MOST_TEXTS = 3;

/** @hime5 vpa-lintframe.test.native-check.most-rules */
const MOST_RULES = 5;

/** @hime5 vpa-lintframe.test.native-check.none */
const NONE = 0;

/** @hime5 vpa-lintframe.test.native-check.no-rule */
const NO_RULE = "no rule";

/** @hime5 vpa-lintframe.test.native-check.in-turn */
const IN_TURN = "an addon asked again after another one";

/** @hime5 vpa-lintframe.test.native-check.together */
const TOGETHER = "neighbours of one addon";

/** @hime5 vpa-lintframe.test.native-check.input */
const InputSchema = Schema.Struct({
  root: Schema.String,
  files: Schema.Struct({ path: Schema.String, text: Schema.String }).pipe(Schema.Array),
  read: Schema.Struct({ marker: Schema.String }),
}).pipe(Schema.fromJsonString);

/** @hime5 vpa-lintframe.test.native-check.calls-schema */
const CallsSchema = Schema.Struct({
  name: Schema.String,
  options: Schema.Struct({ word: Schema.String }),
}).pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 vpa-lintframe.test.native-check.json */
const JsonSchema = Schema.fromJsonString(Schema.Unknown);

/** @hime5 vpa-lintframe.test.native-check.note */
type Note = (addon: string) => void;

/** @hime5 vpa-lintframe.addon.native-check-test.asked-arb */
const askedArb = record({
  addon: constantFrom("left", "right"),
  name: constantFrom("one", "two"),
  word: constantFrom("a", "é", "none"),
});

/** @hime5 vpa-lintframe.addon.native-check-test.plan-arb */
const planArb = record({
  texts: array(constantFrom("", "a", "é a", "😀"), { maxLength: MOST_TEXTS }),
  asked: array(askedArb, { maxLength: MOST_RULES }),
});

const filesOf = ({ texts }: Plan): readonly { readonly path: string; readonly text: string }[] =>
  pipe(
    texts,
    Arr.map((text, index) => ({ path: `${String(index)}.md`, text })),
  );

const reportedBy = (
  { addon, name, word }: Asked,
  files: ReturnType<typeof filesOf>,
): readonly Omit<Finding, "rule">[] =>
  pipe(
    files,
    Arr.filter(({ text }) => Str.includes(word)(text)),
    Arr.map(({ path, text }) => {
      const found = { file: path, message: `${addon} ${name} ${word}` };
      if (name === "one") {
        return found;
      }
      return {
        ...found,
        line: text.length,
        column: word.length,
        length: word.length,
        fix: { range: [NONE, text.length], text: word },
      };
    }),
  );

const addonOf = (addon: string, note: Note): Addon => ({
  vpaLintframeVersion: () => "",
  rules: () => "",
  check: (input, rules): string => {
    note(addon);
    const given = new TextDecoder().decode(input);
    return pipe(
      Schema.decodeOption(InputSchema)(given),
      Option.product(Schema.decodeOption(CallsSchema)(rules)),
      Option.map(([read, calls]) =>
        pipe(
          calls,
          Arr.map(({ name, options }) =>
            reportedBy({ addon, name, word: options.word }, read.files),
          ),
        ),
      ),
      Option.flatMap(Schema.encodeUnknownOption(JsonSchema)),
      Option.getOrElse(() => "the addon could not read the call"),
    );
  },
});

const idOf = ({ addon, name }: Asked): string => `${addon}/${name}`;

const checksOf = ({ asked }: Plan, note: Note): readonly Check[] => {
  const addons = { left: addonOf("left", note), right: addonOf("right", note) };
  return pipe(
    asked,
    Arr.flatMap((one) =>
      pipe(
        Rec.get<string, Addon>(addons, one.addon),
        Option.map((addon) => ({
          id: idOf(one),
          rule: {
            meta: { description: one.name, readsOtherFiles: false },
            native: { addon, name: one.name, file: `${one.addon}.node` },
          },
          options: { word: one.word },
        })),
        Option.toArray,
      ),
    ),
  );
};

const written = (found: Finding): Readonly<Record<string, unknown>> => ({
  rule: found.rule,
  file: found.file,
  message: found.message,
  ...Rec.getSomes<string, unknown>({
    line: Option.fromUndefinedOr(found.line),
    column: Option.fromUndefinedOr(found.column),
    length: Option.fromUndefinedOr(found.length),
    fix: Option.fromUndefinedOr(found.fix),
  }),
});

const callsOf = ({ asked }: Plan): readonly string[] =>
  pipe(
    asked,
    Arr.map(({ addon }) => addon),
    Arr.dedupeAdjacent,
  );

const reached = (plan: Plan): readonly string[] => {
  const calls = callsOf(plan);
  return pipe(
    [
      [NO_RULE, Arr.isReadonlyArrayEmpty(plan.asked)],
      [IN_TURN, calls.length > Arr.dedupe(calls).length],
      [TOGETHER, plan.asked.length > calls.length],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

oracleProperty({
  id: "vpa-lintframe.addon.check-native",
  owns: ["src/addon/native-check.ts#checkNative"],
  law: {
    statement:
      "A linter gets the findings that each rule reports on its files, under the rule's id and in the order of the rules it gave, with the place and the fix that the rule set. Rules of one addon that follow each other are asked in one call, and an addon without a rule is not called.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Rules written in Rust",
    limits: "Two addons that answer in this process, two rules each, and at most three files.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [NO_RULE, IN_TURN, TOGETHER],
    constructed: [
      {
        name: NO_RULE,
        enters: [NO_RULE],
        build: (generated: Plan): Plan => ({ ...generated, asked: [] }),
      },
      {
        name: "two addons in turn, one of them with neighbours",
        enters: [IN_TURN, TOGETHER],
        build: (): Plan => ({
          texts: ["é a", "a"],
          asked: [
            { addon: "left", name: "two", word: "a" },
            { addon: "left", name: "one", word: "é" },
            { addon: "right", name: "two", word: "é" },
            { addon: "left", name: "two", word: "none" },
          ],
        }),
      },
    ],
  },
  reached,
  model: (plan) => ({
    calls: callsOf(plan),
    findings: pipe(
      plan.asked,
      Arr.flatMap((asked) =>
        pipe(
          reportedBy(asked, filesOf(plan)),
          Arr.map((found) => ({ rule: idOf(asked), ...found })),
        ),
      ),
    ),
  }),
  driver: (plan, observe) => {
    const called: string[] = [];
    const checks = checksOf(plan, (addon) => {
      called.push(addon);
    });
    return checkNative({ root: "/r", files: filesOf(plan), read: { marker: "" } })(checks).pipe(
      Effect.map(Arr.map(written)),
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((findings) =>
        Effect.sync(() => {
          observe(CALLS, called);
          observe(FINDINGS, findings);
        }),
      ),
      Effect.runPromise,
    );
  },
  check: (_plan, observations, expected) => {
    const at = (checkpoint: string): unknown =>
      pipe(
        observations,
        Arr.findFirst((observation) => observation.checkpoint === checkpoint),
        Option.map(({ value }) => value),
        Option.getOrElse(() => "nothing observed"),
      );
    return (
      differs(FINDINGS, LAW, at(FINDINGS), expected.findings) ??
      differs(CALLS, CALLS_LAW, at(CALLS), expected.calls) ??
      pass
    );
  },
  calibrations: [
    {
      name: "loses the findings",
      law: LAW,
      history: { constructed: "two addons in turn, one of them with neighbours" },
      corrupt: (observations): readonly Observation[] =>
        pipe(
          observations,
          Arr.map(({ checkpoint, value }) => {
            if (checkpoint === FINDINGS) {
              return { checkpoint, value: [] };
            }
            return { checkpoint, value };
          }),
        ),
    },
    {
      name: "calls an addon once per rule",
      law: CALLS_LAW,
      history: { constructed: "two addons in turn, one of them with neighbours" },
      corrupt: (observations): readonly Observation[] =>
        pipe(
          observations,
          Arr.map(({ checkpoint, value }) => {
            if (checkpoint === CALLS) {
              return { checkpoint, value: ["left", "left", "right", "left"] };
            }
            return { checkpoint, value };
          }),
        ),
    },
  ],
});
