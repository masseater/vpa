import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Formatter,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  pipe,
} from "effect";
import { boolean, record } from "fast-check";

import { composeFrom } from "#/compose/index.ts";

import { BUILT_IN } from "./index.ts";

const leavesIn = (path: string, value: unknown): readonly string[] => {
  if (Arr.isArray(value)) {
    return pipe(
      value,
      Arr.flatMap((item) => leavesIn(path, item)),
    );
  }
  if (Predicate.isObject(value)) {
    return pipe(
      Rec.toEntries({ ...value }),
      Arr.flatMap(([name, inner]) => leavesIn(`${path} ${name}`, inner)),
    );
  }
  return [`${path} = ${Formatter.format(value)}`];
};

/** @hime5 vpa-presets.test.presets.selection */
type Selection = Readonly<Record<string, boolean>>;

/** @hime5 vpa-presets.test.presets.seen */
const Seen = Schema.Struct({ message: Schema.String, missing: Schema.Array(Schema.String) });

/** @hime5 vpa-presets.test.presets.runs */
const RUNS = 100;

/** @hime5 vpa-presets.test.presets.lone-base */
const LONE_BASE = 1;

/** @hime5 vpa-presets.test.presets.in-turn */
const IN_TURN = 1;

/** @hime5 vpa-presets.test.presets.checkpoint */
const COMPOSED = "composed";

/** @hime5 vpa-presets.test.presets.all */
const ALL = "all of them";

/** @hime5 vpa-presets.test.presets.names */
const NAMES = [
  "better-auth",
  "effect-csv",
  "effect-tar",
  "named-exports",
  "nothing-unused",
  "openfeature",
  "simple-code",
  "stripe",
  "vitest",
  "vp-fmt",
  "vp-lint",
  "vp-run",
  "vpa-git-hooks",
  "vpa-skills",
];

const selectionOf = (names: readonly string[]): Selection =>
  Rec.fromIterableWith(NAMES, (name) => [name, Arr.contains(names, name)]);

const chosenIn = (selection: Selection): readonly string[] =>
  pipe(
    NAMES,
    Arr.filter((name) => selection[name] === true),
  );

const composedOf = (names: readonly string[]): Effect.Effect<typeof Seen.Type> => {
  const presets = Rec.fromIterableWith(names, (name) => [name, true]);
  return composeFrom(BUILT_IN)([{ name: "root", config: { presets } }], Option.none()).pipe(
    Effect.match({
      onFailure: ({ message }) => ({ message, missing: [] }),
      onSuccess: (settings) => ({ message: "", missing: leavesIn("", settings) }),
    }),
  );
};

/** @hime5 vpa-presets.test.presets.alone */
const ALONE = Effect.forEach(
  NAMES,
  (name) => composedOf([name]).pipe(Effect.map(({ missing }) => ({ name, missing }))),
  { concurrency: IN_TURN },
).pipe(Effect.cached, Effect.flatten);

const seenFor = Effect.fn(function* seenFor(
  selection: Selection,
): Effect.fn.Return<typeof Seen.Type> {
  const alone = yield* ALONE;
  const { message, missing: together } = yield* composedOf(chosenIn(selection));
  const owed = pipe(
    alone,
    Arr.filter(({ name }) => selection[name] === true),
    Arr.flatMap(({ missing }) => missing),
  );
  return { message, missing: Arr.difference(owed, together) };
});

const seenIn = (observations: readonly Observation[]): typeof Seen.Type =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.findFirst(Schema.is(Seen)),
    Option.getOrElse(() => ({ message: "nothing seen", missing: [] })),
  );

/** @hime5 vpa-presets.test.presets.agree */
const AGREE = "no two presets contradict each other";

/** @hime5 vpa-presets.test.presets.hold */
const HOLD = "each preset gives beside the others what it gives alone";

oracleProperty({
  id: "vpa-presets.presets.together",
  owns: ["src/presets/index.ts#BUILT_IN"],
  law: {
    statement:
      "Any selection of the presets of this package composes, and its settings hold everything that each chosen preset gives alone.",
    authority: "libs/vpa-presets/README.md, Core Concepts",
    limits: "The 14 presets, switched on at the root without exceptions.",
  },
  histories: {
    arbitrary: record(Rec.fromIterableWith(NAMES, (name) => [name, boolean()])),
    runs: RUNS,
    fixedSeeds: [RUNS],
    bases: LONE_BASE,
    states: [ALL],
    constructed: [{ name: ALL, enters: [ALL], build: (): Selection => selectionOf(NAMES) }],
  },
  reached: (selection) => Arr.liftPredicate(() => chosenIn(selection).length === NAMES.length)(ALL),
  model: () => ({ message: "", missing: [] }),
  driver: (selection, observe) =>
    seenFor(selection).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((seen) =>
        Effect.sync(() => {
          observe(COMPOSED, seen);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_selection, observations, expected) => {
    const { message, missing } = seenIn(observations);
    return (
      differs(COMPOSED, AGREE, message, expected.message) ??
      differs(COMPOSED, HOLD, missing, expected.missing) ??
      pass
    );
  },
  calibrations: [
    {
      name: "loses a ban",
      law: HOLD,
      history: { constructed: ALL },
      corrupt: (): readonly Observation[] => [
        { checkpoint: COMPOSED, value: { message: "", missing: ["fallow bannedDependencies"] } },
      ],
    },
  ],
});
