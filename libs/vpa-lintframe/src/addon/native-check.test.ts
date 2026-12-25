import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Cause,
  Effect,
  Exit,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { array, constantFrom, record } from "fast-check";

import { checkNative } from "./native-check.ts";

type Check = Parameters<ReturnType<typeof checkNative>>[0][number];

type Addon = Check["rule"]["native"]["addon"];

type Finding = Effect.Success<ReturnType<ReturnType<typeof checkNative>>>[number];

const idOf = ({ addon, name }: Asked): string => `${addon}/${name}`;

/** @hime5 vpa-lintframe.test.native-check.asked */
interface Asked {
  readonly addon: string;
  readonly name: string;
  readonly word: string;
}

/** @hime5 vpa-lintframe.test.native-check.plan */
interface Plan {
  readonly read: string;
  readonly texts: readonly string[];
  readonly asked: readonly Asked[];
}

/** @hime5 vpa-lintframe.test.native-check.expected */
interface Expected {
  readonly calls: readonly string[];
  readonly failure: string;
  readonly findings: readonly unknown[];
}

/** @hime5 vpa-lintframe.test.native-check.law */
const LAW = "each rule reports under its own id what it finds, in the order of the rules";

/** @hime5 vpa-lintframe.test.native-check.calls-law */
const CALLS_LAW = "rules of one addon that follow each other share one call";

/** @hime5 vpa-lintframe.test.native-check.failure-law */
const FAILURE_LAW = "a rule left without an answer fails the check and names what gave none";

/** @hime5 vpa-lintframe.test.native-check.findings */
const FINDINGS = "findings";

/** @hime5 vpa-lintframe.test.native-check.failure */
const FAILURE = "failure";

/** @hime5 vpa-lintframe.test.native-check.no-failure */
const NO_FAILURE = "no failure";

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

/** @hime5 vpa-lintframe.test.native-check.one */
const ONE = 1;

/** @hime5 vpa-lintframe.test.native-check.no-rule */
const NO_RULE = "no rule";

/** @hime5 vpa-lintframe.test.native-check.in-turn */
const IN_TURN = "an addon asked again after another one";

/** @hime5 vpa-lintframe.test.native-check.together */
const TOGETHER = "neighbours of one addon";

/** @hime5 vpa-lintframe.test.native-check.silent */
const SILENT = "an addon that gives no findings";

/** @hime5 vpa-lintframe.test.native-check.panicked-state */
const PANICKED = "a rule that panics";

/** @hime5 vpa-lintframe.test.native-check.unwritable */
const UNWRITABLE = "an input that JSON cannot hold";

/** @hime5 vpa-lintframe.test.native-check.throws */
const THROWS = "throws";

/** @hime5 vpa-lintframe.test.native-check.mumbles */
const MUMBLES = "mumbles";

/** @hime5 vpa-lintframe.test.native-check.recorded */
const RECORDED = "recorded spans that nobody receives";

/** @hime5 vpa-lintframe.test.native-check.broken */
const BROKEN = "it broke";

/** @hime5 vpa-lintframe.test.native-check.panicked */
interface Panicked {
  readonly call?: number;
  readonly file?: string;
  readonly reason: string;
}

/** @hime5 vpa-lintframe.test.native-check.panics */
const PANICS: Readonly<Record<string, (call: number) => Panicked>> = {
  "panics on a file": (call) => ({ call, file: "0.md", reason: BROKEN }),
  "panics alone": (call) => ({ call, reason: BROKEN }),
  "panics unnamed": () => ({ reason: BROKEN }),
};

/** @hime5 vpa-lintframe.test.native-check.panicked-at */
const PANICKED_AT: Readonly<Record<string, (asked: Asked) => string>> = {
  "panics on a file": (asked) => `${idOf(asked)} が 0.md で失敗した`,
  "panics alone": (asked) => `${idOf(asked)} が失敗した`,
  "panics unnamed": ({ addon }) => `${addon}.node が失敗した`,
};

/** @hime5 vpa-lintframe.test.native-check.input-failure */
const INPUT_FAILURE = "Rust のルールへ渡す入力を JSON にできない: SchemaError(";

/** @hime5 vpa-lintframe.test.native-check.reads */
const READS = { words: { marker: "" }, endless: 1n };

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
  word: constantFrom("a", "é", "none", THROWS, MUMBLES, ...Rec.keys(PANICS)),
});

/** @hime5 vpa-lintframe.addon.native-check-test.plan-arb */
const planArb = record({
  read: constantFrom(...Rec.keys(READS)),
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

const panicIn = (calls: typeof CallsSchema.Type): Option.Option<Panicked> =>
  pipe(
    calls,
    Arr.map(({ options }, index) =>
      pipe(
        Rec.get(PANICS, options.word),
        Option.map((panic) => panic(index)),
      ),
    ),
    Arr.getSomes,
    Arr.head,
  );

const findingsIn = (
  addon: string,
  { files }: typeof InputSchema.Type,
  calls: typeof CallsSchema.Type,
): readonly unknown[] =>
  pipe(
    calls,
    Arr.map(({ name, options }) => reportedBy({ addon, name, word: options.word }, files)),
  );

const answerOf = (addon: string, given: string, rules: string): Option.Option<string> =>
  pipe(
    Schema.decodeOption(InputSchema)(given),
    Option.product(Schema.decodeOption(CallsSchema)(rules)),
    Option.map(([read, calls]) =>
      Option.match(panicIn(calls), {
        onSome: (panicked): unknown => ({ panicked }),
        onNone: () => ({ findings: findingsIn(addon, read, calls) }),
      }),
    ),
    Option.flatMap(Schema.encodeUnknownOption(JsonSchema)),
  );

const addonOf = (addon: string, note: Note): Addon => ({
  vpaLintframeVersion: () => "",
  recordSpans: (): void => {
    note(RECORDED);
  },
  takeSpans: () => RECORDED,
  rules: () => "",
  check: (input, rules): string => {
    note(addon);
    if (Str.includes(THROWS)(rules)) {
      throw new Error(THROWS);
    }
    return pipe(
      answerOf(addon, new TextDecoder().decode(input), rules),
      Option.filter(() => !Str.includes(MUMBLES)(rules)),
      Option.getOrElse(() => MUMBLES),
    );
  },
});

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

const wordsOf = (asked: readonly Asked[]): readonly string[] =>
  pipe(
    asked,
    Arr.map(({ word }) => word),
  );

const isPanicking = ({ word }: Asked): boolean => Rec.has(PANICS, word);

const isAnswered = (asked: readonly Asked[]): boolean =>
  pipe(
    asked,
    Arr.every((one) => one.word !== THROWS && one.word !== MUMBLES && !isPanicking(one)),
  );

const panicText = (asked: readonly Asked[]): string =>
  pipe(
    asked,
    Arr.findFirst(isPanicking),
    Option.flatMap((one) =>
      pipe(
        Rec.get(PANICKED_AT, one.word),
        Option.map((place) => `${place(one)}: ${BROKEN}`),
      ),
    ),
    Option.getOrElse(() => NO_FAILURE),
  );

const failureOf = (asked: Arr.NonEmptyReadonlyArray<Asked>): string => {
  const { addon } = Arr.headNonEmpty(asked);
  if (Arr.contains(THROWS)(wordsOf(asked))) {
    return `${addon}.node failed: Error: ${THROWS}`;
  }
  if (Arr.contains(MUMBLES)(wordsOf(asked))) {
    return `${addon}.node failed: `;
  }
  return panicText(asked);
};

const groupsOf = ({ asked }: Plan): readonly Arr.NonEmptyReadonlyArray<Asked>[] =>
  Arr.match(asked, {
    onEmpty: () => [],
    onNonEmpty: Arr.groupWith((one, other) => one.addon === other.addon),
  });

const foundBy = (plan: Plan): readonly unknown[] =>
  pipe(
    plan.asked,
    Arr.flatMap((asked) =>
      pipe(
        reportedBy(asked, filesOf(plan)),
        Arr.map((found) => ({ rule: idOf(asked), ...found })),
      ),
    ),
  );

const expectedOf = (plan: Plan): Expected => {
  const groups = groupsOf(plan);
  if (plan.read === "endless" && Arr.isReadonlyArrayNonEmpty(groups)) {
    return { calls: [], failure: INPUT_FAILURE, findings: [] };
  }
  const answered = pipe(groups, Arr.takeWhile(isAnswered));
  const calls = pipe(
    groups,
    Arr.take(answered.length + ONE),
    Arr.map((group) => Arr.headNonEmpty(group).addon),
  );
  return Option.match(Arr.get(groups, answered.length), {
    onNone: () => ({ calls, failure: NO_FAILURE, findings: foundBy(plan) }),
    onSome: (silent) => ({ calls, failure: failureOf(silent), findings: [] }),
  });
};

const reached = (plan: Plan): readonly string[] => {
  const { calls, failure } = expectedOf(plan);
  const isTogether = pipe(
    groupsOf(plan),
    Arr.take(calls.length),
    Arr.some((group) => group.length > ONE),
  );
  return pipe(
    [
      [NO_RULE, Arr.isReadonlyArrayEmpty(plan.asked)],
      [IN_TURN, calls.length > Arr.dedupe(calls).length],
      [TOGETHER, isTogether],
      [SILENT, Str.includes(".node failed")(failure)],
      [PANICKED, Str.includes(BROKEN)(failure)],
      [UNWRITABLE, failure === INPUT_FAILURE],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

const messageOf = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause);
  if (Predicate.isError(error)) {
    return error.message;
  }
  return String(error);
};

oracleProperty({
  id: "vpa-lintframe.addon.check-native",
  owns: ["src/addon/native-check.ts#checkNative"],
  law: {
    statement:
      "A linter gets the findings that each rule reports on its files, under the rule's id and in the order of the rules it gave, with the place and the fix that the rule set. Rules of one addon that follow each other are asked in one call, and an addon without a rule is not called. When an addon throws or answers something other than findings, the check fails and names the addon's file, and when a rule panics, it names the rule and the file on which it does, as far as the addon knows them. No later addon is called. An input that JSON cannot hold fails the check before any addon is called.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Rules written in Rust",
    limits: "Two addons that answer in this process, two rules each, and at most three files.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [NO_RULE, IN_TURN, TOGETHER, SILENT, PANICKED, UNWRITABLE],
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
          read: "words",
          texts: ["é a", "a"],
          asked: [
            { addon: "left", name: "two", word: "a" },
            { addon: "left", name: "one", word: "é" },
            { addon: "right", name: "two", word: "é" },
            { addon: "left", name: "two", word: "none" },
          ],
        }),
      },
      {
        name: "an addon that throws after another one answered",
        enters: [SILENT],
        build: (generated: Plan): Plan => ({
          ...generated,
          read: "words",
          asked: [
            { addon: "left", name: "one", word: "a" },
            { addon: "right", name: "one", word: THROWS },
            { addon: "left", name: "two", word: "a" },
          ],
        }),
      },
      {
        name: "an addon that answers no findings",
        enters: [SILENT],
        build: (generated: Plan): Plan => ({
          ...generated,
          read: "words",
          asked: [{ addon: "right", name: "one", word: MUMBLES }],
        }),
      },
      ...pipe(
        Rec.keys(PANICS),
        Arr.map((word) => ({
          name: `a rule that ${word}, behind one that reports`,
          enters: [PANICKED],
          build: (generated: Plan): Plan => ({
            ...generated,
            read: "words",
            asked: [
              { addon: "left", name: "one", word: "a" },
              { addon: "left", name: "two", word },
              { addon: "right", name: "one", word: "a" },
            ],
          }),
        })),
      ),
      {
        name: UNWRITABLE,
        enters: [UNWRITABLE],
        build: (generated: Plan): Plan => ({
          ...generated,
          read: "endless",
          asked: [{ addon: "left", name: "one", word: "a" }],
        }),
      },
    ],
  },
  reached,
  model: expectedOf,
  driver: (plan, observe) => {
    const called: string[] = [];
    const checks = checksOf(plan, (addon) => {
      called.push(addon);
    });
    const read = Rec.get<string, unknown>(READS, plan.read);
    const checking = Effect.suspend(() =>
      checkNative({ root: "/r", files: filesOf(plan), read: Option.getOrThrow(read) })(checks),
    );
    return Effect.promise(() => Effect.runPromiseExit(checking)).pipe(
      Effect.map(
        Exit.match({
          onFailure: (cause) => ({ failure: messageOf(cause), findings: [] }),
          onSuccess: (found) => ({ failure: NO_FAILURE, findings: pipe(found, Arr.map(written)) }),
        }),
      ),
      Effect.flatMap(({ failure, findings }) =>
        Effect.sync(() => {
          observe(CALLS, called);
          observe(FAILURE, failure);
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
    const failure = Str.slice(NONE, expected.failure.length)(String(at(FAILURE)));
    return (
      differs(FAILURE, FAILURE_LAW, failure, expected.failure) ??
      differs(FINDINGS, LAW, at(FINDINGS), expected.findings) ??
      differs(CALLS, CALLS_LAW, at(CALLS), expected.calls) ??
      pass
    );
  },
  calibrations: [
    {
      name: "hides an addon that throws",
      law: FAILURE_LAW,
      history: { constructed: "an addon that throws after another one answered" },
      corrupt: (observations): readonly Observation[] =>
        pipe(
          observations,
          Arr.map(({ checkpoint, value }) => {
            if (checkpoint === FAILURE) {
              return { checkpoint, value: NO_FAILURE };
            }
            return { checkpoint, value };
          }),
        ),
    },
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
