import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";
import { array, boolean, constantFrom, integer, record } from "fast-check";

import { mergeOutcomes } from "./diagnostic.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

/** @hime5 vpa.test.diagnostic.runs */
const RUNS = 100;

/** @hime5 vpa.test.diagnostic.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa.test.diagnostic.most-parts */
const MOST_PARTS = 4;

/** @hime5 vpa.test.diagnostic.words */
const WORDS = ["first", "second"];

/** @hime5 vpa.test.diagnostic.no-findings */
const NO_FINDINGS = 0;

/** @hime5 vpa.test.diagnostic.few */
const FEW = 2;

/** @hime5 vpa.test.diagnostic.many */
const MANY = 30;

/** @hime5 vpa.test.diagnostic.absent */
const ABSENT = "absent";

/** @hime5 vpa.test.diagnostic.given */
type Given = number | typeof ABSENT;

/** @hime5 vpa.test.diagnostic.part */
interface Part {
  readonly files: Given;
  readonly commits: Given;
  readonly packages: Given;
  readonly rules: Given;
  readonly findings: number;
  readonly readsWholeRepository: boolean;
}

/** @hime5 vpa.test.diagnostic.plan */
type Plan = readonly Part[];

/** @hime5 vpa.test.diagnostic.law */
const LAW = "a merged outcome says what its parts say together";

/** @hime5 vpa.test.diagnostic.merged */
const MERGED = "merged";

/** @hime5 vpa.test.diagnostic.beside-a-silent-one */
const BESIDE_A_SILENT_ONE = "a part that gives a count beside one that gives none";

/** @hime5 vpa.test.diagnostic.nothing-given */
const NOTHING_GIVEN = "no part gives any count";

/** @hime5 vpa.test.diagnostic.later-reads-it-all */
const LATER_READS_IT_ALL = "only a later part reads the whole repository";

/** @hime5 vpa.test.diagnostic.count-arb */
const countArb = constantFrom<Given>(ABSENT, NO_FINDINGS, FEW, MANY);

/** @hime5 vpa.test.diagnostic.part-arb */
const partArb = record({
  files: countArb,
  commits: countArb,
  packages: countArb,
  rules: countArb,
  findings: integer({ min: NO_FINDINGS, max: WORDS.length }),
  readsWholeRepository: boolean(),
});

/** @hime5 vpa.test.diagnostic.silent */
const SILENT: Part = {
  files: ABSENT,
  commits: ABSENT,
  packages: ABSENT,
  rules: ABSENT,
  findings: NO_FINDINGS,
  readsWholeRepository: false,
};

/** @hime5 vpa.test.diagnostic.counting */
const COUNTING: Part = {
  files: FEW,
  commits: FEW,
  packages: FEW,
  rules: MANY,
  findings: WORDS.length,
  readsWholeRepository: false,
};

const joined =
  (both: (one: number, other: number) => number) =>
  (one: Given, other: Given): Given => {
    if (one === ABSENT) {
      return other;
    }
    if (other === ABSENT) {
      return one;
    }
    return both(one, other);
  };

const added = joined((one, other) => one + other);

const larger = joined((one, other) => Math.max(one, other));

const together = (one: Part, other: Part): Part => ({
  files: added(one.files, other.files),
  commits: added(one.commits, other.commits),
  packages: added(one.packages, other.packages),
  rules: larger(one.rules, other.rules),
  findings: one.findings + other.findings,
  readsWholeRepository: one.readsWholeRepository || other.readsWholeRepository,
});

const written = (given: Given): Option.Option<number> =>
  Option.liftPredicate(given, Predicate.isNumber);

const findingsOf = ({ findings }: Part, part: number): Outcome["findings"] =>
  pipe(
    WORDS,
    Arr.take(findings),
    Arr.map((message) => ({ rule: "rule", file: String(part), message })),
  );

const outcomeOf = (part: Part, index: number): Outcome => ({
  findings: findingsOf(part, index),
  readsWholeRepository: part.readsWholeRepository,
  ...Rec.getSomes({
    files: written(part.files),
    commits: written(part.commits),
    packages: written(part.packages),
    rules: written(part.rules),
  }),
});

const wordsIn = (plan: Plan): readonly string[] => {
  const words: string[] = [];
  for (const [part, { findings }] of plan.entries()) {
    for (const word of WORDS.slice(NO_FINDINGS, findings)) {
      words.push(`${part}:${word}`);
    }
  }
  return words;
};

const expectedOf = (plan: Plan): readonly unknown[] => [
  Arr.reduce(plan, SILENT, together),
  wordsIn(plan),
];

const given = (count: number | undefined): Given => count ?? ABSENT;

const observedIn = (outcome: Outcome): readonly unknown[] => {
  const { findings, readsWholeRepository = false } = outcome;
  const said: Part = {
    files: given(outcome.files),
    commits: given(outcome.commits),
    packages: given(outcome.packages),
    rules: given(outcome.rules),
    findings: findings.length,
    readsWholeRepository,
  };
  return [
    said,
    pipe(
      findings,
      Arr.map(({ file, message }) => `${file}:${message}`),
    ),
  ];
};

const isSilent = ({ files, commits, packages, rules }: Part): boolean =>
  pipe(
    [files, commits, packages, rules],
    Arr.every((count) => count === ABSENT),
  );

const readsItAll = ({ readsWholeRepository }: Part): boolean => readsWholeRepository;

const reached = (plan: Plan): readonly string[] => {
  const [first = SILENT, ...later] = plan;
  const counting = pipe(
    plan,
    Arr.filter(({ files }) => files !== ABSENT),
  );
  return pipe(
    [
      [BESIDE_A_SILENT_ONE, counting.length > NO_FINDINGS && counting.length < plan.length],
      [NOTHING_GIVEN, pipe(plan, Arr.every(isSilent))],
      [LATER_READS_IT_ALL, !readsItAll(first) && pipe(later, Arr.some(readsItAll))],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

oracleProperty({
  id: "vpa.merge-outcomes",
  owns: ["src/diagnostic.ts#mergeOutcomes"],
  law: {
    statement:
      "Merging the outcomes of several checks gives the outcome of one check that did the work of all: their findings one after another, the sum of the files, of the commits and of the packages, and the most rules that one of them ran. A count that no part gives stays absent, and the merged check reads the whole repository as soon as one part does.",
    authority: "libs/vpa/skills/write-tool/SKILL.md, The check and Fixes",
    limits: "At most four outcomes of two findings each.",
  },
  histories: {
    arbitrary: array(partArb, { maxLength: MOST_PARTS }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [BESIDE_A_SILENT_ONE, NOTHING_GIVEN, LATER_READS_IT_ALL],
    constructed: [
      {
        name: BESIDE_A_SILENT_ONE,
        enters: [BESIDE_A_SILENT_ONE],
        build: (): Plan => [COUNTING, SILENT, { ...COUNTING, rules: FEW }],
      },
      {
        name: NOTHING_GIVEN,
        enters: [NOTHING_GIVEN],
        build: (): Plan => [SILENT, SILENT],
      },
      {
        name: LATER_READS_IT_ALL,
        enters: [LATER_READS_IT_ALL],
        build: (): Plan => [COUNTING, { ...COUNTING, readsWholeRepository: true }],
      },
    ],
  },
  reached,
  model: expectedOf,
  driver: (plan, observe) =>
    Effect.sync(() => pipe(plan, Arr.map(outcomeOf), mergeOutcomes, observedIn)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(MERGED, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(
      MERGED,
      LAW,
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
  calibrations: [
    {
      name: "keeps the first part alone",
      law: LAW,
      history: { constructed: LATER_READS_IT_ALL },
      corrupt: (): readonly Observation[] => [
        { checkpoint: MERGED, value: expectedOf([COUNTING]) },
      ],
    },
  ],
});
