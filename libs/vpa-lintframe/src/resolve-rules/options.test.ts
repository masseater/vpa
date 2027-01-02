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
import { constantFrom, record, uniqueArray } from "fast-check";

import { layersOf } from "#/settings/index.ts";
import type { Override, RuleMeta } from "#/settings/index.ts";

import { optionsRead } from "./options.ts";

type RuleEntry = Override["rules"][string];

/** @hime5 vpa-lintframe.test.options.any-schema */
type AnySchema = Schema.Codec<unknown, unknown>;

/** @hime5 vpa-lintframe.test.options.field */
interface Field {
  readonly name: string;
  readonly kind: string;
  readonly presence: string;
}

/** @hime5 vpa-lintframe.test.options.given */
interface Given {
  readonly name: string;
  readonly value: string;
}

/** @hime5 vpa-lintframe.test.options.plan */
interface Plan {
  readonly fields: readonly Field[];
  readonly given: readonly Given[];
}

/** @hime5 vpa-lintframe.test.options.told */
type Told = readonly [place: string, text: string];

/** @hime5 vpa-lintframe.test.options.kind */
interface Kind {
  readonly schema: AnySchema;
  readonly standsIn: string;
  readonly misfits: (value: unknown, text: string) => readonly Told[];
}

/** @hime5 vpa-lintframe.test.options.runs */
const RUNS = 200;

/** @hime5 vpa-lintframe.test.options.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.options.law */
const LAW = "a rule receives the options that its schema reads, and none that it does not take";

/** @hime5 vpa-lintframe.test.options.read */
const READ = "read";

/** @hime5 vpa-lintframe.test.options.refused */
const REFUSED = "ルールに渡したオプションが、ルールの受け取る形に合わない";

/** @hime5 vpa-lintframe.test.options.missing */
const MISSING = "書かないといけない";

/** @hime5 vpa-lintframe.test.options.id */
const ID = "notes/one";

/** @hime5 vpa-lintframe.test.options.place */
const PLACE = `["rules"]["${ID}"][1]`;

/** @hime5 vpa-lintframe.test.options.names */
const NAMES = ["left", "right", "middle"];

/** @hime5 vpa-lintframe.test.options.stranger */
const STRANGER = "stranger";

/** @hime5 vpa-lintframe.test.options.required */
const REQUIRED = "required";

/** @hime5 vpa-lintframe.test.options.optional */
const OPTIONAL = "optional";

/** @hime5 vpa-lintframe.test.options.with-default */
const WITH_DEFAULT = "with a default";

/** @hime5 vpa-lintframe.test.options.least-most */
const LEAST_MOST = 1;

/** @hime5 vpa-lintframe.test.options.not-json */
const NOT_JSON = "JSON で書ける値にする。今は NaN";

/** @hime5 vpa-lintframe.test.options.places-without-json */
const PLACES_WITHOUT_JSON: Readonly<Record<string, string>> = {
  NaN: "",
  '{"deep":NaN}': '["deep"]',
};

/** @hime5 vpa-lintframe.test.options.option-values */
const OPTION_VALUES: Readonly<Record<string, unknown>> = {
  "1": LEAST_MOST,
  '"dash"': "dash",
  '"x"': "x",
  true: true,
  null: Option.getOrNull(Option.none()),
  "[]": [],
  '["x"]': ["x"],
  '["x",1]': ["x", LEAST_MOST],
  '["x",true]': ["x", true],
  '["x",true,1]': ["x", true, LEAST_MOST],
  "{}": {},
  NaN: Number.NaN,
  '{"deep":NaN}': { deep: Number.NaN },
  '{"deep":true}': { deep: true },
  '{"deep":true,"most":1}': { deep: true, most: LEAST_MOST },
  '{"deep":1,"most":1}': { deep: LEAST_MOST, most: LEAST_MOST },
  '{"most":true,"other":1}': { most: true, other: LEAST_MOST },
};

const valueOf = (text: string): unknown => Option.getOrNull(Rec.get(OPTION_VALUES, text));

const expects =
  (isMet: (value: unknown) => boolean, name: string) =>
  (value: unknown, text: string): readonly Told[] =>
    pipe(
      Option.liftPredicate(["", `Expected ${name}, got ${text}`] as const, () => !isMet(value)),
      Option.toArray,
    );

const inside =
  (step: string) =>
  ([place, text]: Told): Told => [`${step}${place}`, text];

const isKeyed = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isObject(value) && !Arr.isArray(value);

const unknownName = (names: readonly string[]): string => {
  if (Arr.isReadonlyArrayEmpty(names)) {
    return "この名前は無い。受け取るオプションは 1 つも無い";
  }
  return `この名前は無い。使えるのは ${Arr.join(names, ", ")}`;
};

const misfitWord = (item: unknown, index: number): readonly Told[] => {
  const place = String(index);
  return pipe(
    expects(Predicate.isString, "string")(item, String(item)),
    Arr.map(inside(`[${place}]`)),
  );
};

const misfitWords = (value: unknown, text: string): readonly Told[] => {
  if (!Arr.isArray(value)) {
    return expects(Arr.isArray, "array")(value, text);
  }
  return pipe(value, Arr.flatMap(misfitWord));
};

/** @hime5 vpa-lintframe.test.options.name-and-count */
const NAME_AND_COUNT = [
  { isMet: Predicate.isString, type: "string" },
  { isMet: Predicate.isBoolean, type: "boolean" },
];

const misfitPair = (value: unknown, text: string): readonly Told[] => {
  if (!Arr.isArray(value)) {
    return expects(Arr.isArray, "array")(value, text);
  }
  const items: readonly unknown[] = value;
  const both = pipe(
    NAME_AND_COUNT,
    Arr.flatMap(({ isMet, type }, index) => {
      const step = inside(`[${String(index)}]`);
      return pipe(
        Arr.get(items, index),
        Option.match({
          onNone: (): readonly Told[] => [["", MISSING]],
          onSome: (item) => expects(isMet, type)(item, String(item)),
        }),
        Arr.map(step),
      );
    }),
  );
  const others = pipe(
    Arr.drop(items, NAME_AND_COUNT.length),
    Arr.map((item, index): Told => {
      const place = String(NAME_AND_COUNT.length + index);
      return [`[${place}]`, `Unexpected key with value ${String(item)}`];
    }),
  );
  return [...both, ...others];
};

/** @hime5 vpa-lintframe.test.options.depth-names */
const DEPTH_NAMES = ["deep", "most"];

const misfitDepth = (value: unknown, text: string): readonly Told[] => {
  if (!isKeyed(value)) {
    return expects(isKeyed, "object")(value, text);
  }
  const { deep, most = LEAST_MOST, ...others } = value;
  const isMissing = Predicate.isUndefined(deep);
  return [
    ...pipe(
      Rec.keys(others),
      Arr.map((name) => [`["${name}"]`, unknownName(DEPTH_NAMES)] as const),
    ),
    ...pipe(
      Option.liftPredicate(['["deep"]', MISSING] as const, () => isMissing),
      Option.toArray,
    ),
    ...pipe(
      expects((given) => isMissing || Predicate.isBoolean(given), "boolean")(deep, String(deep)),
      Arr.map(inside('["deep"]')),
    ),
    ...pipe(expects(Predicate.isNumber, "number")(most, String(most)), Arr.map(inside('["most"]'))),
  ];
};

/** @hime5 vpa-lintframe.test.options.kinds */
const KINDS: Readonly<Record<string, Kind>> = {
  number: {
    schema: Schema.Finite,
    standsIn: "1",
    misfits: expects(Predicate.isNumber, "number"),
  },
  flag: {
    schema: Schema.Boolean,
    standsIn: "true",
    misfits: expects(Predicate.isBoolean, "boolean"),
  },
  choice: {
    schema: Schema.Literals(["dash", "star"]),
    standsIn: '"dash"',
    misfits: expects((value) => value === "dash", '"dash" | "star"'),
  },
  words: {
    schema: Schema.Array(Schema.String),
    standsIn: '["x"]',
    misfits: misfitWords,
  },
  pair: {
    schema: Schema.Tuple([Schema.String, Schema.Boolean]),
    standsIn: '["x",true]',
    misfits: misfitPair,
  },
  depth: {
    schema: Schema.Struct({ deep: Schema.Boolean, most: Schema.optionalKey(Schema.Finite) }),
    standsIn: '{"deep":true}',
    misfits: misfitDepth,
  },
};

const kindOf = (name: string): Kind => pipe(Rec.get(KINDS, name), Option.getOrThrow);

const schemaOf = ({ kind, presence }: Field): AnySchema => {
  const { schema, standsIn } = kindOf(kind);
  if (presence === OPTIONAL) {
    return Schema.optionalKey(schema);
  }
  if (presence === WITH_DEFAULT) {
    const filled = Effect.succeed(valueOf(standsIn));
    return pipe(schema, Schema.withDecodingDefaultKey(filled));
  }
  return schema;
};

const namesOf = (fields: readonly { readonly name: string }[]): readonly string[] =>
  pipe(
    fields,
    Arr.map(({ name }) => name),
  );

const givenAs = (given: readonly Given[]): Readonly<Record<string, unknown>> =>
  pipe(
    given,
    Arr.map(({ name, value }) => [name, valueOf(value)] as const),
    Rec.fromEntries,
  );

const withoutJsonIn = (given: readonly Given[]): readonly Told[] =>
  pipe(
    given,
    Arr.map(({ name, value }) =>
      pipe(
        Rec.get(PLACES_WITHOUT_JSON, value),
        Option.map((place): Told => [`["${name}"]${place}`, NOT_JSON]),
      ),
    ),
    Arr.getSomes,
  );

const misfitsIn = ({ fields, given }: Plan): readonly Told[] => {
  const withoutJson = withoutJsonIn(given);
  if (Arr.isReadonlyArrayNonEmpty(withoutJson)) {
    return withoutJson;
  }
  const strangers = pipe(
    Arr.difference(namesOf(given), namesOf(fields)),
    Arr.map((name) => [`["${name}"]`, unknownName(namesOf(fields))] as const),
  );
  const misfits = pipe(
    fields,
    Arr.flatMap(({ name, kind, presence }) =>
      pipe(
        given,
        Arr.findFirst((one) => one.name === name),
        Option.match({
          onNone: (): readonly Told[] =>
            pipe(
              Option.liftPredicate(["", MISSING] as const, () => presence === REQUIRED),
              Option.toArray,
            ),
          onSome: ({ value }) => kindOf(kind).misfits(valueOf(value), value),
        }),
        Arr.map(inside(`["${name}"]`)),
      ),
    ),
  );
  return [...strangers, ...misfits];
};

const defaultsIn = ({ fields, given }: Plan): readonly Given[] =>
  pipe(
    fields,
    Arr.filter(({ presence }) => presence === WITH_DEFAULT),
    Arr.filter(({ name }) => !Arr.contains(namesOf(given), name)),
    Arr.map(({ name, kind }) => ({ name, value: kindOf(kind).standsIn })),
  );

const sorted = (lines: readonly string[]): readonly string[] => pipe(lines, Arr.sortBy(Str.Order));

const expectedOf = (plan: Plan): unknown => {
  const misfits = misfitsIn(plan);
  if (Arr.isReadonlyArrayEmpty(misfits)) {
    return givenAs([...plan.given, ...defaultsIn(plan)]);
  }
  return [
    REFUSED,
    ...pipe(
      misfits,
      Arr.map(([place, text]) => `${PLACE}${place}: ${text}`),
      sorted,
    ),
  ];
};

const ruleOf = ({ fields }: Plan): RuleMeta => ({
  meta: { description: "Says what it received" },
  options: Schema.Struct(
    pipe(
      fields,
      Arr.map((field) => [field.name, schemaOf(field)] as const),
      Rec.fromEntries,
    ),
  ),
});

const readFrom = Effect.fn(
  function* readFrom(plan: Plan) {
    const rule = ruleOf(plan);
    const options = givenAs(plan.given);
    const entry: RuleEntry = ["error", options];

    const layers = layersOf({ rules: Rec.singleton(ID, entry) });
    const optionsOf = yield* optionsRead(layers, () => Option.some(rule));
    return { ...optionsOf(ID, options) };
  },
  Effect.match({
    onFailure: ({ message }): unknown => {
      const [header, ...lines] = Str.split(message, "\n");
      return [header, ...pipe(lines, Arr.map(Str.trim), sorted)];
    },
    onSuccess: (read) => read,
  }),
);

/** @hime5 vpa-lintframe.test.options.field-arb */
const fieldArb = record({
  name: constantFrom(...NAMES),
  kind: constantFrom(...Rec.keys(KINDS)),
  presence: constantFrom(REQUIRED, OPTIONAL, WITH_DEFAULT),
});

/** @hime5 vpa-lintframe.test.options.given-arb */
const givenArb = record({
  name: constantFrom(...NAMES, STRANGER),
  value: constantFrom(...Rec.keys(OPTION_VALUES)),
});

/** @hime5 vpa-lintframe.test.options.plan-arb */
const planArb = record({
  fields: uniqueArray(fieldArb, { selector: ({ name }) => name }),
  given: uniqueArray(givenArb, { selector: ({ name }) => name }),
});

/** @hime5 vpa-lintframe.test.options.fits */
const FITS = "fits";

/** @hime5 vpa-lintframe.test.options.without-fields */
const WITHOUT_FIELDS = "a rule that takes nothing gets something";

/** @hime5 vpa-lintframe.test.options.left-out */
const LEFT_OUT = "a required name is left out";

/** @hime5 vpa-lintframe.test.options.filled */
const FILLED = "a default fills a name";

/** @hime5 vpa-lintframe.test.options.several */
const SEVERAL = "several misfits at once";

/** @hime5 vpa-lintframe.test.options.without-json */
const WITHOUT_JSON = "a value that JSON cannot write";

const fitText = (kind: string): string => `a ${kind} fits`;

const misfitText = (kind: string): string => `a ${kind} does not fit`;

const givenKinds = ({ fields, given }: Plan): readonly (readonly [Field, Given])[] =>
  pipe(
    fields,
    Arr.flatMap((field) =>
      pipe(
        given,
        Arr.filter(
          ({ name, value }) => name === field.name && !Rec.has(PLACES_WITHOUT_JSON, value),
        ),
        Arr.map((one) => [field, one] as const),
      ),
    ),
  );

const reachedIn = (plan: Plan): readonly string[] => {
  const misfits = misfitsIn(plan);
  const isMissing = pipe(
    misfits,
    Arr.some(([, text]) => text === MISSING),
  );
  const states = pipe(
    [
      [FITS, Arr.isReadonlyArrayEmpty(misfits)],
      [
        WITHOUT_FIELDS,
        Arr.isReadonlyArrayEmpty(plan.fields) && Arr.isReadonlyArrayNonEmpty(plan.given),
      ],
      [LEFT_OUT, isMissing],
      [FILLED, Arr.isReadonlyArrayNonEmpty(defaultsIn(plan))],
      [SEVERAL, misfits.length > Arr.length(["one"])],
      [WITHOUT_JSON, Arr.isReadonlyArrayNonEmpty(withoutJsonIn(plan.given))],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
  const kinds = pipe(
    givenKinds(plan),
    Arr.map(([{ kind }, { value }]) => {
      if (Arr.isReadonlyArrayEmpty(kindOf(kind).misfits(valueOf(value), value))) {
        return fitText(kind);
      }
      return misfitText(kind);
    }),
  );
  return Arr.dedupe([...states, ...kinds]);
};

const oneField = (kind: string, value: string): Plan => ({
  fields: [{ name: "left", kind, presence: REQUIRED }],
  given: [{ name: "left", value }],
});

const valueIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.head,
    Option.getOrElse(() => "nothing observed"),
  );

oracleProperty({
  id: "vpa-lintframe.options.values",
  owns: [
    "src/resolve-rules/options.ts#optionsRead",
    "src/settings/misfit.ts#misfitsOf",
    "src/settings/misfit.ts#lineOf",
  ],
  law: {
    statement:
      "For every schema that a rule declares and every object written as its options, the check goes on exactly when the schema accepts the object, and the rule then receives what the schema reads from it, with the defaults of the names that are left out. Otherwise the failure names every misfit at once, with its place: a name that the rule does not take, with those that it takes, a required name that is left out, and a value of another type. A value that JSON cannot write is refused before the schema reads anything.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings",
    limits:
      "At most three names a rule and one that it does not take, six kinds of values, one of them an object of its own.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [
      FITS,
      WITHOUT_FIELDS,
      LEFT_OUT,
      FILLED,
      SEVERAL,
      WITHOUT_JSON,
      ...pipe(Rec.keys(KINDS), Arr.map(fitText)),
      ...pipe(Rec.keys(KINDS), Arr.map(misfitText)),
    ],
    constructed: [
      ...pipe(
        Rec.toEntries(KINDS),
        Arr.map(([kind, { standsIn }]) => ({
          name: fitText(kind),
          enters: [fitText(kind), FITS],
          build: (): Plan => oneField(kind, standsIn),
        })),
      ),
      ...pipe(
        Rec.keys(KINDS),
        Arr.map((kind) => ({
          name: misfitText(kind),
          enters: [misfitText(kind)],
          build: (): Plan => oneField(kind, "null"),
        })),
      ),
      {
        name: WITHOUT_FIELDS,
        enters: [WITHOUT_FIELDS],
        build: (): Plan => ({ fields: [], given: [{ name: STRANGER, value: "1" }] }),
      },
      {
        name: WITHOUT_JSON,
        enters: [WITHOUT_JSON],
        build: (): Plan => oneField("depth", '{"deep":NaN}'),
      },
      {
        name: FILLED,
        enters: [FILLED],
        build: (): Plan => ({
          fields: [{ name: "left", kind: "depth", presence: WITH_DEFAULT }],
          given: [],
        }),
      },
      {
        name: SEVERAL,
        enters: [SEVERAL, LEFT_OUT],
        build: (): Plan => ({
          fields: [
            { name: "left", kind: "number", presence: REQUIRED },
            { name: "right", kind: "depth", presence: REQUIRED },
          ],
          given: [
            { name: STRANGER, value: "1" },
            { name: "right", value: '{"most":true,"other":1}' },
          ],
        }),
      },
    ],
  },
  reached: reachedIn,
  model: expectedOf,
  driver: (plan, observe) =>
    readFrom(plan).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((read) =>
        Effect.sync(() => {
          observe(READ, read);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(READ, LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "ignores a name that the rule does not take",
      law: LAW,
      history: { constructed: WITHOUT_FIELDS },
      corrupt: (): readonly Observation[] => [{ checkpoint: READ, value: {} }],
    },
  ],
});
