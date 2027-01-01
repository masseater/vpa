import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { layersOf } from "./layers.ts";
import { ownFrom } from "./own.ts";
import type { LintSettings, RuleMeta } from "./settings.ts";

/** @hime5 vpa-lintframe.test.own.most-added */
const MOST_ADDED = 3;

/** @hime5 vpa-lintframe.test.own.added-schema */
const AddedSchema = Schema.Array(Schema.String).check(Schema.isMaxLength(MOST_ADDED));

/** @hime5 vpa-lintframe.test.own.own */
const OwnSchema = Schema.Struct({
  marker: Schema.optional(Schema.Unknown),
  tools: Schema.optional(Schema.Unknown),
  added: Schema.optional(AddedSchema),
});

type Own = typeof OwnSchema.Type;

/** @hime5 vpa-lintframe.test.own.settings */
type Settings = LintSettings<RuleMeta, Own>;

type OwnFields = Parameters<typeof ownFrom<RuleMeta, Own>>[1];

/** @hime5 vpa-lintframe.test.own.layer */
interface Layer {
  readonly fields: string;
  readonly added: string;
}

/** @hime5 vpa-lintframe.test.own.plan */
interface Plan {
  readonly isNested: boolean;
  readonly base: Layer;
  readonly preset: Layer;
  readonly own: Layer;
}

/** @hime5 vpa-lintframe.test.own.written */
interface Written {
  readonly place: string;
  readonly value: unknown;
}

/** @hime5 vpa-lintframe.test.own.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.own.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.own.law */
const LAW = "the layers of an own field add up as the linter says, and to nothing that it refuses";

/** @hime5 vpa-lintframe.test.own.own-settings */
const OWN = "own";

/** @hime5 vpa-lintframe.test.own.refused */
const REFUSED = "extends と重ねた設定が、リンターの受け取る形に合わない";

/** @hime5 vpa-lintframe.test.own.nothing */
const NOTHING = "nothing";

/** @hime5 vpa-lintframe.test.own.fields */
const FIELDS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  [NOTHING]: {},
  word: { marker: "left" },
  list: { marker: ["left"] },
  "list and word": { marker: ["right"], tools: "left" },
  "one tool": { tools: { one: "left" } },
  "two tools": { tools: { one: "right", two: ["left"] } },
  "deep tool": { tools: { two: { deep: "left" } } },
  "deeper tool": { tools: { two: { deeper: ["right"] } } },
};

/** @hime5 vpa-lintframe.test.own.added */
const ADDED: Readonly<Record<string, readonly string[]>> = {
  "an empty list": [],
  one: ["one"],
  "two and three": ["two", "three"],
};

/** @hime5 vpa-lintframe.test.own.cleared */
const CLEARED = "a cleared field";

/** @hime5 vpa-lintframe.test.own.layer-arb */
const layerArb = record({
  fields: constantFrom(CLEARED, ...Rec.keys(FIELDS)),
  added: constantFrom(NOTHING, CLEARED, ...Rec.keys(ADDED)),
});

/** @hime5 vpa-lintframe.test.own.plan-arb */
const planArb = record({ isNested: boolean(), base: layerArb, preset: layerArb, own: layerArb });

const clearedField = (name: string): Readonly<Record<string, unknown>> =>
  Rec.singleton(name, Option.getOrUndefined(Option.none()));

const fieldsOf = ({ fields }: Layer): Readonly<Record<string, unknown>> =>
  pipe(
    Rec.get(FIELDS, fields),
    Option.getOrElse(() => clearedField("tools")),
  );

const addedOf = ({ added }: Layer): Readonly<Record<string, unknown>> => {
  if (added === CLEARED) {
    return clearedField("added");
  }
  return Rec.getSomes({ added: Rec.get(ADDED, added) });
};

const settingsOf = (layer: Layer, below: readonly Settings[]): Settings => ({
  ...fieldsOf(layer),
  ...addedOf(layer),
  extends: below,
  rules: {},
  plugins: {},
  overrides: [],
  ignores: ["old/**"],
});

const composed = ({ base, preset, own, isNested }: Plan): Settings => {
  const lowest = settingsOf(base, []);
  if (isNested) {
    return settingsOf(own, [settingsOf(preset, [lowest])]);
  }
  return settingsOf(own, [lowest, settingsOf(preset, [])]);
};

const stackedIn = ({ base, preset, own }: Plan): readonly Layer[] => [base, preset, own];

const isKeyed = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isObject(value) && !Arr.isArray(value);

const writtenIn =
  (place: string) =>
  (value: unknown): readonly Written[] => {
    if (isKeyed(value)) {
      return pipe(
        Rec.toEntries(value),
        Arr.flatMap(([key, inner]) => writtenIn(`${place}${key}/`)(inner)),
      );
    }
    return pipe(
      Option.liftPredicate({ place, value }, () => !Predicate.isUndefined(value)),
      Option.toArray,
    );
  };

const inPlaces = (written: readonly Written[]): Readonly<Record<string, unknown>> =>
  pipe(
    written,
    Arr.map(({ place, value }) => [place, value] as const),
    Rec.fromEntries,
  );

const overlap = (one: string, other: string): boolean =>
  Str.startsWith(one)(other) || Str.startsWith(other)(one);

const leftOf = (plan: Plan): readonly Written[] => {
  const written = pipe(stackedIn(plan), Arr.map(fieldsOf), Arr.map(writtenIn("")));
  return pipe(
    written,
    Arr.flatMap((layer, index) => {
      const above = pipe(written, Arr.drop(index), Arr.flatten);
      return pipe(
        layer,
        Arr.filter((one) =>
          pipe(
            above,
            Arr.every((other) => Arr.contains(layer, other) || !overlap(one.place, other.place)),
          ),
        ),
      );
    }),
  );
};

const listsAddedIn = (plan: Plan): readonly (readonly string[])[] =>
  pipe(
    stackedIn(plan),
    Arr.map(({ added }) => Rec.get(ADDED, added)),
    Arr.getSomes,
  );

const refusedWith = (words: readonly string[]): string => {
  const given = pipe(
    words,
    Arr.map((word) => `"${word}"`),
    Arr.join(","),
  );
  const most = String(MOST_ADDED);
  return `${REFUSED}\n  ["added"]: Expected a value with a length of at most ${most}, got [${given}]`;
};

const expectedOf = (plan: Plan): unknown => {
  const lists = listsAddedIn(plan);
  const all = Arr.flatten(lists);
  if (Arr.length(all) > MOST_ADDED) {
    return refusedWith(all);
  }
  const added = pipe(
    Option.liftPredicate(all, () => Arr.isReadonlyArrayNonEmpty(lists)),
    Option.map((value) => ({ place: "added/", value })),
    Option.toArray,
  );
  return inPlaces([...leftOf(plan), ...added]);
};

/** @hime5 vpa-lintframe.test.own.linter */
const LINTER: OwnFields = {
  settings: OwnSchema,
  merge: { added: (lower, upper) => [...lower, ...upper] },
};

/** @hime5 vpa-lintframe.test.own.driver */
type Driver = (plan: Plan, observe: (checkpoint: string, value: unknown) => void) => Promise<void>;

const observed =
  (linter: OwnFields): Driver =>
  (plan, observe) =>
    Effect.gen(function* receive() {
      const own = yield* ownFrom(layersOf(composed(plan)), linter);
      return inPlaces(writtenIn("")(own));
    }).pipe(
      Effect.match({
        onFailure: ({ message }): unknown => message,
        onSuccess: (own) => own,
      }),
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(OWN, value);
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

const layerText = ({ fields, added }: Layer): string => `${fields} with ${added}`;

const planText = (plan: Plan): string =>
  pipe(stackedIn(plan), Arr.map(layerText), Arr.join(", below "));

/** @hime5 vpa-lintframe.test.own.states */
const STATES: readonly Omit<Plan, "isNested">[] = [
  {
    base: { fields: "one tool", added: "one" },
    preset: { fields: "deep tool", added: "two and three" },
    own: { fields: "deeper tool", added: "an empty list" },
  },
  {
    base: { fields: "two tools", added: "two and three" },
    preset: { fields: "list and word", added: CLEARED },
    own: { fields: "one tool", added: "one" },
  },
  {
    base: { fields: "two tools", added: "one" },
    preset: { fields: NOTHING, added: NOTHING },
    own: { fields: CLEARED, added: CLEARED },
  },
  {
    base: { fields: "word", added: "two and three" },
    preset: { fields: "list", added: "one" },
    own: { fields: "word", added: "one" },
  },
];

const stateText = (state: Omit<Plan, "isNested">): string => planText({ ...state, isNested: true });

oracleProperty({
  id: "vpa-lintframe.own.fields",
  owns: ["src/settings/own.ts#ownFrom", "src/settings/layers.ts#layersOf"],
  law: {
    statement:
      "For a field that the linter has a function for, a linter receives what this function makes of the values that the layers write, from the lowest layer up. For its other fields it receives everything that a layer writes, except where a layer above it writes the same place, a place inside it or one around it; a list is one value. A field that a layer leaves undefined counts as not written. None of the fields that the frame reads itself is among them. What comes out is refused, with its place, when the linter's schema does not accept it.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings",
    limits:
      "Three layers, nested or side by side, three own fields, one of them with a function that joins two lists, and objects up to three deep.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: pipe(STATES, Arr.map(stateText)),
    constructed: pipe(
      STATES,
      Arr.map((state) => ({
        name: stateText(state),
        enters: [stateText(state)],
        build: ({ isNested }: Plan): Plan => ({ isNested, ...state }),
      })),
    ),
  },
  reached: (plan) =>
    pipe(
      STATES,
      Arr.map(stateText),
      Arr.filter((state) => state === planText(plan)),
    ),
  model: expectedOf,
  driver: observed(LINTER),
  check: (_plan, observations, expected) =>
    differs(OWN, LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "replaces a list instead of joining it",
      law: LAW,
      driver: observed({ settings: OwnSchema }),
    },
    {
      name: "passes the fields of the frame on",
      law: LAW,
      corrupt: (observations): readonly Observation[] =>
        pipe(
          observations,
          Arr.map(({ value }) => ({
            checkpoint: OWN,
            value: {
              ...Rec.singleton("ignores/", ["old/**"]),
              ...Option.getOrElse(Option.liftPredicate(value, isKeyed), () => ({})),
            },
          })),
        ),
    },
  ],
});
