import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { constantFrom, oneof, record, sample } from "fast-check";
import type { Arbitrary } from "fast-check";

import { checkNative, loadNativePlugin } from "#/addon/index.ts";
import { layersOf } from "#/settings/index.ts";
import type { RuleMeta, RuleOptions } from "#/settings/index.ts";

import { optionsRead } from "./options.ts";

type ToolError = Effect.Error<typeof installAll>;

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0][number]["rule"];

/** @hime5 vpa-lintframe.test.options-in-both.read-by */
type ReadBy = (options: RuleOptions) => Effect.Effect<unknown, ToolError>;

/** @hime5 vpa-lintframe.test.options-in-both.answer */
interface Answer {
  readonly written: string;
  readonly refused: readonly string[];
  readonly received: Option.Option<unknown>;
}

/** @hime5 vpa-lintframe.test.options-in-both.plugin */
const PLUGIN = new URL("../../test-plugin/Cargo.toml", import.meta.url).href;

/** @hime5 vpa-lintframe.test.options-in-both.timeout */
const TIMEOUT = 600_000;

/** @hime5 vpa-lintframe.test.options-in-both.name */
const NAME = "says-options";

/** @hime5 vpa-lintframe.test.options-in-both.id */
const ID = `rs/${NAME}`;

/** @hime5 vpa-lintframe.test.options-in-both.runs */
const RUNS = 1000;

/** @hime5 vpa-lintframe.test.options-in-both.enough */
const ENOUGH = 100;

/** @hime5 vpa-lintframe.test.options-in-both.whole-number */
const WholeNumberSchema = Schema.Int.check(
  Schema.isBetween({ minimum: -2_147_483_648, maximum: 2_147_483_647 }),
);

/** @hime5 vpa-lintframe.test.options-in-both.depth */
const DepthSchema = Schema.Struct({
  deep: Schema.Boolean,
  most: Schema.optionalKey(WholeNumberSchema),
});

/** @hime5 vpa-lintframe.test.options-in-both.lines */
const LinesSchema = Schema.Union([Schema.Finite, Schema.Array(Schema.Finite)]);

/** @hime5 vpa-lintframe.test.options-in-both.range */
const RangeSchema = Schema.Struct({ low: WholeNumberSchema, high: WholeNumberSchema }).check(
  Schema.makeFilter(({ low, high }) => low < high),
);

/** @hime5 vpa-lintframe.test.options-in-both.in-typescript */
const IN_TYPESCRIPT: RuleMeta = {
  meta: { description: "Takes what the rule in Rust takes" },
  options: Schema.Struct({
    word: Schema.String,
    most: Schema.optionalKey(WholeNumberSchema),
    share: Schema.optionalKey(Schema.Finite),
    styleOf: Schema.optionalKey(Schema.Literals(["dash", "twoStars"])),
    depth: Schema.optionalKey(DepthSchema),
    names: Schema.String.pipe(Schema.Array, Schema.optionalKey),
    pair: Schema.optionalKey(Schema.Tuple([Schema.String, Schema.Boolean])),
    table: Schema.optionalKey(Schema.Record(Schema.String, DepthSchema)),
    lines: Schema.optionalKey(LinesSchema),
    range: Schema.optionalKey(RangeSchema),
  }),
};

/** @hime5 vpa-lintframe.test.options-in-both.fitting */
const FITTING = {
  word: ['""', '"x"'],
  most: ["0", "-2147483648", "2147483647"],
  share: ["1", "-0.25", "3000000000"],
  styleOf: ['"dash"', '"twoStars"'],
  depth: ['{"deep":true}', '{"deep":false,"most":3}'],
  names: ["[]", '["x","dash"]'],
  pair: ['["x",true]'],
  table: ["{}", '{"one":{"deep":true},"two":{"deep":false,"most":3}}'],
  lines: ["1.5", "[]", "[1,2.5]"],
  range: ['{"low":1,"high":2}'],
};

/** @hime5 vpa-lintframe.test.options-in-both.values */
const VALUES = [
  "null",
  "true",
  "1",
  "1.5",
  "3000000000",
  '"x"',
  "[]",
  '["x",1]',
  '["x",true,1]',
  "[null]",
  "{}",
  '{"most":1}',
  '{"deep":null,"most":1.5}',
  '{"deep":true,"mots":1}',
  '{"one":{"deep":1},"two":{"deep":true,"mots":1}}',
  '{"low":2,"high":1}',
  '{"low":2,"high":1,"mots":1}',
  '{"low":"x"}',
];

const mostlyFitting = (values: readonly string[]): Arbitrary<string> => {
  const fitting = constantFrom(...values);
  return oneof(
    { arbitrary: fitting, weight: 5 },
    { arbitrary: constantFrom(...VALUES), weight: 1 },
  );
};

/** @hime5 vpa-lintframe.test.options-in-both.nothing-else */
const NOTHING_ELSE = {};

/** @hime5 vpa-lintframe.test.options-in-both.taken-arb */
const takenArb = record(pipe(FITTING, Rec.map(mostlyFitting)), { requiredKeys: [] });

/** @hime5 vpa-lintframe.test.options-in-both.written-arb */
const writtenArb = record({
  taken: takenArb,
  others: constantFrom(NOTHING_ELSE, NOTHING_ELSE, NOTHING_ELSE, { stranger: "1", wrod: "null" }),
});

const textOf = (written: Readonly<Record<string, string>>): string => {
  const fields = pipe(
    Rec.toEntries(written),
    Arr.map(([name, value]) => `"${name}":${value}`),
  );
  return `{${Arr.join(fields, ",")}}`;
};

/** @hime5 vpa-lintframe.test.options-in-both.options-schema */
const OptionsSchema = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

/** @hime5 vpa-lintframe.test.options-in-both.told-alike */
const TOLD_ALIKE = ["この名前は無い", "書かないといけない"];

/** @hime5 vpa-lintframe.test.options-in-both.told-as-whole */
const TOLD_AS_WHOLE = ['["pair"]', '["lines"]'];

/** @hime5 vpa-lintframe.test.options-in-both.start */
const START = `["rules"]["${ID}"][1]`;

const comparable = (line: string): string => {
  const inside = Str.slice(START.length)(line);
  const [place] = Str.split(inside, ": ");
  const isAlike = pipe(
    TOLD_ALIKE,
    Arr.some((told) => Str.startsWith(`${place}: ${told}`)(inside)),
  );
  return pipe(
    TOLD_AS_WHOLE,
    Arr.findFirst((field) => Str.startsWith(field)(place)),
    Option.orElse(() => Option.liftPredicate(inside, () => isAlike)),
    Option.getOrElse(() => place),
  );
};

const refusedBy = ({ message }: ToolError): readonly string[] => {
  const [, ...lines] = Str.split(message, "\n");
  return pipe(lines, Arr.map(Str.trim), Arr.map(comparable), Arr.dedupe, Arr.sortBy(Str.Order));
};

const readFor =
  (rule: RuleMeta | NativeRule) =>
  (options: RuleOptions): Effect.Effect<RuleOptions, ToolError> =>
    optionsRead(layersOf({ rules: { [ID]: ["error", options] } }), () => Option.some(rule)).pipe(
      Effect.map((optionsOf) => optionsOf(ID, options)),
    );

const toldBy =
  (rule: NativeRule) =>
  (options: RuleOptions): Effect.Effect<unknown, ToolError> =>
    Effect.gen(function* told() {
      const files = [{ path: "a.md", text: "" }];
      const given = yield* readFor(rule)(options);
      const { findings } = yield* checkNative({ root: "/", files, read: {} })([
        { id: ID, rule, options: given },
      ]);
      const { message } = yield* Effect.fromOption(Arr.head(findings)).pipe(Effect.orDie);
      return yield* Schema.decodeEffect(OptionsSchema)(message).pipe(Effect.orDie);
    });

const answered =
  (readBy: ReadBy) =>
  (written: string): Effect.Effect<Answer> =>
    Effect.gen(function* answer() {
      const options = yield* Schema.decodeEffect(OptionsSchema)(written).pipe(Effect.orDie);
      return yield* readBy(options).pipe(
        Effect.match({
          onFailure: (failure) => ({
            written,
            refused: refusedBy(failure),
            received: Option.none(),
          }),
          onSuccess: (received) => ({ written, refused: [], received: Option.some(received) }),
        }),
      );
    });

layer(fixtureLayer)("the options of a rule written in Rust", (it) => {
  it.effect(
    "are taken and refused as the same declaration takes and refuses them in TypeScript",
    () =>
      Effect.gen(function* alike() {
        const { rules } = yield* loadNativePlugin(PLUGIN);
        const rule = yield* Effect.fromOption(Rec.get(rules, NAME));
        const cases = pipe(
          sample(writtenArb, { numRuns: RUNS, seed: RUNS }),
          Arr.map(({ taken, others }) => textOf({ ...taken, ...others })),
        );
        const inTypeScript = yield* Effect.forEach(cases, answered(readFor(IN_TYPESCRIPT)), {
          concurrency: 1,
        });
        const inRust = yield* Effect.forEach(cases, answered(toldBy(rule)), { concurrency: 1 });
        deepStrictEqual(inRust, inTypeScript);
        const taken = pipe(
          inRust,
          Arr.filter(({ received }) => Option.isSome(received)),
          Arr.length,
        );
        assertTrue(taken > ENOUGH && RUNS - taken > ENOUGH);
      }),
    { timeout: TIMEOUT },
  );
});
