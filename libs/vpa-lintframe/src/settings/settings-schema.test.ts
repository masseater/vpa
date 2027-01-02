import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, Schema, pipe } from "effect";
import { array, constantFrom, nat, record } from "fast-check";

import { settingsSchemaOf } from "./settings-schema.ts";

/** @hime5 vpa-lintframe.test.settings-schema.plan */
interface Plan {
  readonly under: readonly number[];
  readonly beside: number;
  readonly mistake: string;
}

/** @hime5 vpa-lintframe.test.settings-schema.mistake */
interface Mistake {
  readonly layer: Readonly<Record<string, unknown>>;
  readonly says: string;
  readonly at: readonly (string | number)[];
}

/** @hime5 vpa-lintframe.test.settings-schema.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.settings-schema.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.settings-schema.most-depth */
const MOST_DEPTH = 4;

/** @hime5 vpa-lintframe.test.settings-schema.most-beside */
const MOST_BESIDE = 2;

/** @hime5 vpa-lintframe.test.settings-schema.top-override */
const TOP_OVERRIDE = 0;

/** @hime5 vpa-lintframe.test.settings-schema.nested-override */
const NESTED_OVERRIDE = 1;

/** @hime5 vpa-lintframe.test.settings-schema.nothing-wrong */
const NOTHING_WRONG = "nothing";

/** @hime5 vpa-lintframe.test.settings-schema.undescribed */
const UNDESCRIBED = "a rule without a description";

/** @hime5 vpa-lintframe.test.settings-schema.without-struct */
const WITHOUT_STRUCT = "a rule whose options are declared by something else than a struct";

/** @hime5 vpa-lintframe.test.settings-schema.options-as-struct */
const OPTIONS_AS_STRUCT = "ルールの options は Schema.Struct で書く";

/** @hime5 vpa-lintframe.test.settings-schema.accepted */
const ACCEPTED = "accepted";

/** @hime5 vpa-lintframe.test.settings-schema.top */
const TOP = "a mistake in the settings themselves";

/** @hime5 vpa-lintframe.test.settings-schema.deep */
const DEEP = "a mistake in an extends of an extends";

/** @hime5 vpa-lintframe.test.settings-schema.law */
const LAW = "a mistake in the settings is told once, with the place where it is written";

/** @hime5 vpa-lintframe.test.settings-schema.told */
const TOLD = "told";

/** @hime5 vpa-lintframe.test.settings-schema.described */
const DESCRIBED = { description: "Leaves no TODO" };

const pluginOf = (rule: unknown): Readonly<Record<string, unknown>> => ({
  plugins: { notes: { rules: { one: rule } } },
});

/** @hime5 vpa-lintframe.test.settings-schema.mistakes */
const MISTAKES: Readonly<Record<string, Mistake>> = {
  "a warn entry": {
    layer: { rules: { "notes/one": "warn" } },
    says: 'Expected "off" | "error"',
    at: ["rules", "notes/one"],
  },
  "a warn entry in an override": {
    layer: { overrides: [{ files: ["**"], rules: { "notes/one": "warn" } }] },
    says: 'Expected "off" | "error"',
    at: ["overrides", TOP_OVERRIDE, "rules", "notes/one"],
  },
  "an own field of another type": {
    layer: { marker: 1 },
    says: "Expected string",
    at: ["marker"],
  },
  "a key that no linter has": {
    layer: { rulez: {} },
    says: "Expected no excess property",
    at: ["rulez"],
  },
  [UNDESCRIBED]: {
    layer: pluginOf({ meta: {} }),
    says: "ルールの meta.description に説明を書く",
    at: ["plugins", "notes", "rules", "one"],
  },
  "a rule without meta": {
    layer: pluginOf({ create: "nothing" }),
    says: "ルールの meta.description に説明を書く",
    at: ["plugins", "notes", "rules", "one"],
  },
  [WITHOUT_STRUCT]: {
    layer: pluginOf({ meta: DESCRIBED, options: { max: Schema.Finite } }),
    says: OPTIONS_AS_STRUCT,
    at: ["plugins", "notes", "rules", "one"],
  },
  "a rule whose options are declared by a schema of any names": {
    layer: pluginOf({ meta: DESCRIBED, options: Schema.Record(Schema.String, Schema.Finite) }),
    says: OPTIONS_AS_STRUCT,
    at: ["plugins", "notes", "rules", "one"],
  },
  "a rule whose options are declared by a schema of a text": {
    layer: pluginOf({ meta: DESCRIBED, options: Schema.String }),
    says: OPTIONS_AS_STRUCT,
    at: ["plugins", "notes", "rules", "one"],
  },
  "a Rust plugin without its module": {
    layer: { plugins: { notes: { native: 1 } } },
    says: "Expected string",
    at: ["plugins", "notes", "native"],
  },
};

/** @hime5 vpa-lintframe.test.settings-schema.fine */
const FINE: Readonly<Record<string, unknown>> = {
  ...pluginOf({ meta: DESCRIBED, options: Schema.Struct({ max: Schema.Finite }) }),
  marker: "left",
  rules: { "notes/one": ["error", { max: 1 }] },
  overrides: [{ files: ["docs/**"], rules: { "notes/one": "off" } }],
  ignores: ["old/**"],
};

/** @hime5 vpa-lintframe.test.settings-schema.plan-arb */
const planArb = record({
  under: array(nat({ max: MOST_BESIDE }), { maxLength: MOST_DEPTH }),
  beside: nat({ max: MOST_BESIDE }),
  mistake: constantFrom(NOTHING_WRONG, ...Rec.keys(MISTAKES)),
});

/** @hime5 vpa-lintframe.test.settings-schema.strictly */
const STRICTLY = { onExcessProperty: "error" } as const;

/** @hime5 vpa-lintframe.test.settings-schema.own */
const OwnSchema = Schema.Struct({ marker: Schema.optionalKey(Schema.String) });

const mistakeOf = ({ mistake }: Plan): Option.Option<Mistake> => Rec.get(MISTAKES, mistake);

const fineTimes = (count: number): readonly unknown[] => pipe([FINE, FINE], Arr.take(count));

const wrapped = (
  { under, beside }: Plan,
  lowest: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> =>
  Arr.match(under, {
    onEmpty: () => lowest,
    onNonEmpty: ([before, ...deeper]) => ({
      ...FINE,
      extends: [
        ...fineTimes(before),
        wrapped({ under: deeper, beside, mistake: NOTHING_WRONG }, lowest),
        ...fineTimes(beside),
      ],
    }),
  });

const settingsOf = (plan: Plan): unknown =>
  wrapped(
    plan,
    pipe(mistakeOf(plan), Option.match({ onNone: () => FINE, onSome: ({ layer }) => layer })),
  );

const bracketed = (part: string | number): string => {
  if (Predicate.isString(part)) {
    return `["${part}"]`;
  }
  return `[${String(part)}]`;
};

const expectedOf = (plan: Plan): string =>
  pipe(
    mistakeOf(plan),
    Option.match({
      onNone: () => ACCEPTED,
      onSome: ({ says, at }) => {
        const above = pipe(
          plan.under,
          Arr.flatMap((index) => ["extends", index]),
        );
        const place = pipe([...above, ...at], Arr.map(bracketed), Arr.join(""));
        return `${says}\n  at ${place}`;
      },
    }),
  );

const reached = (plan: Plan): readonly string[] => {
  const isMistaken = Option.isSome(mistakeOf(plan));
  return pipe(
    [
      [NOTHING_WRONG, !isMistaken],
      [UNDESCRIBED, plan.mistake === UNDESCRIBED],
      [WITHOUT_STRUCT, plan.mistake === WITHOUT_STRUCT],
      [TOP, isMistaken && Arr.isReadonlyArrayEmpty(plan.under)],
      [DEEP, isMistaken && plan.under.length > NESTED_OVERRIDE],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

oracleProperty({
  id: "vpa-lintframe.settings-schema.mistakes",
  owns: [
    "src/settings/settings-schema.ts#settingsSchemaOf",
    "src/settings/settings.ts#pluginsSchemaOf",
  ],
  law: {
    statement:
      "Settings with a mistake are refused before anything is linted, at whatever depth of extends it is written. The failure says what is expected there and the path from the key of the linter to the mistake, through every extends above it. A rule without a description, or one that declares its options by something else than a struct, is refused where its plugin is written. Settings without a mistake are accepted.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings",
    limits: "One mistake at a time, at most four layers deep and four layers beside each other.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [NOTHING_WRONG, UNDESCRIBED, WITHOUT_STRUCT, TOP, DEEP],
    constructed: [
      {
        name: NOTHING_WRONG,
        enters: [NOTHING_WRONG],
        build: (generated: Plan): Plan => ({ ...generated, mistake: NOTHING_WRONG }),
      },
      {
        name: TOP,
        enters: [TOP],
        build: (): Plan => ({ under: [], beside: 0, mistake: "a warn entry" }),
      },
      {
        name: WITHOUT_STRUCT,
        enters: [WITHOUT_STRUCT, TOP],
        build: (): Plan => ({ under: [], beside: 0, mistake: WITHOUT_STRUCT }),
      },
      {
        name: DEEP,
        enters: [DEEP, UNDESCRIBED],
        build: (): Plan => ({
          under: [NESTED_OVERRIDE, TOP_OVERRIDE],
          beside: 1,
          mistake: UNDESCRIBED,
        }),
      },
    ],
  },
  reached,
  model: expectedOf,
  driver: (plan, observe) =>
    Effect.suspend(() =>
      Schema.decodeUnknownEffect(settingsSchemaOf(OwnSchema))(settingsOf(plan), STRICTLY),
    ).pipe(
      Effect.match({ onFailure: ({ message }) => message, onSuccess: () => ACCEPTED }),
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((told) =>
        Effect.sync(() => {
          observe(TOLD, told);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(
      TOLD,
      LAW,
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
  calibrations: [
    {
      name: "tells the place inside the layer only",
      law: LAW,
      history: { constructed: DEEP },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: TOLD,
          value: expectedOf({ under: [], beside: 0, mistake: UNDESCRIBED }),
        },
      ],
    },
  ],
});
