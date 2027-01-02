import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { inOrder } from "./order.ts";

type Finding = ReturnType<typeof inOrder>[number];

/** @hime5 vpa-lintframe.test.order.placed */
interface Placed {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly rule: string;
}

/** @hime5 vpa-lintframe.test.order.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.order.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.order.most-findings */
const MOST_FINDINGS = 6;

/** @hime5 vpa-lintframe.test.order.whole-file */
const WHOLE_FILE = 0;

/** @hime5 vpa-lintframe.test.order.early-place */
const EARLY_PLACE = 1;

/** @hime5 vpa-lintframe.test.order.own-place */
const OWN_PLACE = 1;

/** @hime5 vpa-lintframe.test.order.tenth */
const TENTH = 10;

/** @hime5 vpa-lintframe.test.order.law */
const LAW = "findings stand in the order of their place, their message and their rule";

/** @hime5 vpa-lintframe.test.order.ordered */
const ORDERED = "ordered";

/** @hime5 vpa-lintframe.test.order.alike */
const ALIKE = "two findings alike in place, message and rule";

/** @hime5 vpa-lintframe.test.order.on-the-file */
const ON_THE_FILE = "a finding on a whole file after one on a line of it";

/** @hime5 vpa-lintframe.test.order.by-number */
const BY_NUMBER = "line 10 before line 2";

/** @hime5 vpa-lintframe.test.order.by-code */
const BY_CODE = "a name in lower case before one in upper case";

/** @hime5 vpa-lintframe.test.order.keys */
const KEYS: readonly (keyof Placed)[] = ["file", "line", "column", "message", "rule"];

/** @hime5 vpa-lintframe.test.order.placed-arb */
const placedArb = record({
  file: constantFrom("a.md", "B.md", "a/c.md", "é.md"),
  line: constantFrom(WHOLE_FILE, EARLY_PLACE, EARLY_PLACE + EARLY_PLACE, TENTH),
  column: constantFrom(WHOLE_FILE, EARLY_PLACE, TENTH),
  message: constantFrom("x", "Y", "あ"),
  rule: constantFrom("p/one", "p/Two"),
});

/** @hime5 vpa-lintframe.test.order.plan-arb */
const planArb = array(placedArb, { maxLength: MOST_FINDINGS });

/** @hime5 vpa-lintframe.test.order.plan */
type Plan = readonly Placed[];

/** @hime5 vpa-lintframe.test.order.somewhere */
const SOMEWHERE: Placed = {
  file: "a.md",
  line: EARLY_PLACE,
  column: EARLY_PLACE,
  message: "x",
  rule: "p/one",
};

const isBefore =
  (other: Placed) =>
  (one: Placed): boolean =>
    pipe(
      KEYS,
      Arr.findFirst((key) => one[key] !== other[key]),
      Option.exists((key) => one[key] < other[key]),
    );

const isAlike =
  (other: Placed) =>
  (one: Placed): boolean =>
    pipe(
      KEYS,
      Arr.every((key) => one[key] === other[key]),
    );

const rankIn =
  (plan: Plan) =>
  (placed: Placed, index: number): number => {
    const before = pipe(plan, Arr.filter(isBefore(placed)));
    const earlier = pipe(plan, Arr.take(index), Arr.filter(isAlike(placed)));
    return before.length + earlier.length;
  };

const orderedBySearch = (plan: Plan): readonly number[] => {
  const ranks = pipe(plan, Arr.map(rankIn(plan)));
  return pipe(
    plan,
    Arr.map((_placed, rank) => ranks.indexOf(rank)),
  );
};

const written = (place: number): Option.Option<number> =>
  Option.liftPredicate(place, (given) => given !== WHOLE_FILE);

const findingOf = ({ file, line, column, message, rule }: Placed, index: number): Finding => ({
  file,
  message,
  rule,
  fix: { start: index, end: index, text: "" },
  ...Rec.getSomes({ line: written(line), column: written(column) }),
});

const cameFrom = ({ fix }: Finding): readonly number[] =>
  pipe(
    Option.fromUndefinedOr(fix),
    Option.map(({ start }) => start),
    Option.toArray,
  );

const reached = (plan: Plan): readonly string[] => {
  const pairs = pipe(
    plan,
    Arr.flatMap((one, index) =>
      pipe(
        plan,
        Arr.drop(index + OWN_PLACE),
        Arr.map((other) => [one, other] as const),
      ),
    ),
  );
  const isAnyPair = (holds: (one: Placed, other: Placed) => boolean): boolean =>
    pipe(
      pairs,
      Arr.some(([one, other]) => holds(one, other)),
    );
  return pipe(
    [
      [ALIKE, isAnyPair((one, other) => isAlike(one)(other))],
      [
        ON_THE_FILE,
        isAnyPair(
          (one, other) =>
            one.file === other.file && one.line !== WHOLE_FILE && other.line === WHOLE_FILE,
        ),
      ],
      [
        BY_NUMBER,
        isAnyPair(
          (one, other) =>
            one.file === other.file &&
            one.line === TENTH &&
            other.line === EARLY_PLACE + EARLY_PLACE,
        ),
      ],
      [BY_CODE, isAnyPair((one, other) => one.file === "a.md" && other.file === "B.md")],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

oracleProperty({
  id: "vpa-lintframe.order",
  owns: ["src/check-files/order.ts#inOrder"],
  law: {
    statement:
      "The findings of a check stand in the order of their file, line, column, message and rule, whatever order the linter and the cache gave them in. Texts are compared by their code units and not by a locale, numbers as numbers, and a finding on a whole file stands before those on its lines. Findings alike in all five keep their order.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Findings",
    limits: "At most six findings in four files.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [ALIKE, ON_THE_FILE, BY_NUMBER, BY_CODE],
    constructed: [
      {
        name: ALIKE,
        enters: [ALIKE],
        build: (): Plan => [SOMEWHERE, { ...SOMEWHERE, message: "Y" }, SOMEWHERE],
      },
      {
        name: ON_THE_FILE,
        enters: [ON_THE_FILE],
        build: (): Plan => [SOMEWHERE, { ...SOMEWHERE, line: WHOLE_FILE, column: WHOLE_FILE }],
      },
      {
        name: BY_NUMBER,
        enters: [BY_NUMBER],
        build: (): Plan => [
          { ...SOMEWHERE, line: TENTH },
          { ...SOMEWHERE, line: EARLY_PLACE + EARLY_PLACE },
        ],
      },
      {
        name: BY_CODE,
        enters: [BY_CODE],
        build: (): Plan => [SOMEWHERE, { ...SOMEWHERE, file: "B.md" }],
      },
    ],
  },
  reached,
  model: orderedBySearch,
  driver: (plan, observe) =>
    Effect.sync(() => pipe(plan, Arr.map(findingOf), inOrder, Arr.flatMap(cameFrom))).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(ORDERED, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(
      ORDERED,
      LAW,
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
  calibrations: [
    {
      name: "leaves the findings as they came",
      law: LAW,
      history: { constructed: BY_NUMBER },
      corrupt: (): readonly Observation[] => [
        { checkpoint: ORDERED, value: [WHOLE_FILE, EARLY_PLACE] },
      ],
    },
  ],
});
