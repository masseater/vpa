import type { TextlintKernelFilterRule, TextlintKernelRule } from "@textlint/kernel";
import { Array as Arr, Predicate, Record as Rec, Schema, String as Str, pipe } from "effect";

type Rule = TextlintKernelRule["rule"];

type Filter = TextlintKernelFilterRule["rule"];

/** @hime5 vpa-textlint.settings.switch */
type Switch = boolean | object;

/** @hime5 vpa-textlint.settings.switches */
export type Switches = Readonly<Record<string, Switch>>;

export type TextlintRuleOptions = NonNullable<TextlintKernelRule["options"]>;

/** @hime5 vpa-textlint.settings.textlint-preset */
export interface TextlintPreset {
  readonly rules: Readonly<Record<string, Rule>>;
  readonly rulesConfig: Readonly<Record<string, TextlintRuleOptions>>;
}

/** @hime5 vpa-textlint.settings.textlint-settings */
export interface TextlintSettings {
  readonly rules?: Switches;
  readonly filters?: Switches;
  readonly presets?: Readonly<Record<string, TextlintPreset>>;
  readonly filterModules?: Readonly<Record<string, Filter>>;
  readonly ignores?: readonly string[];
  readonly reportUnusedDirectives?: boolean;
}

/** @internal */
export const isSwitch = (value: unknown): value is Switch =>
  Predicate.isBoolean(value) || Predicate.isObjectOrArray(value);

const isRule = (value: unknown): value is Rule =>
  Predicate.isFunction(value) ||
  (Predicate.hasProperty(value, "linter") && Predicate.isFunction(value.linter));

const isPreset = (value: unknown): value is TextlintPreset =>
  Predicate.hasProperty(value, "rules") &&
  Predicate.isObject(value.rules) &&
  pipe(Rec.values(value.rules), Arr.every(isRule)) &&
  Predicate.hasProperty(value, "rulesConfig") &&
  Predicate.isObject(value.rulesConfig);

const isFilter = (value: unknown): value is Filter => Predicate.isFunction(value);

const optionalRecordOf = <Value>(
  value: Schema.Codec<Value>,
): Schema.optionalKey<Schema.$Record<Schema.String, Schema.Codec<Value>>> =>
  Schema.optionalKey(Schema.Record(Schema.String, value));

/** @hime5 vpa-textlint.settings.negation */
const NEGATION = "!";

/** @hime5 vpa-textlint.settings.ignored-glob */
const IgnoredGlobSchema = Schema.NonEmptyString.check(
  Schema.makeFilter((glob: string) => !Str.startsWith(NEGATION)(glob), {
    expected: "a glob without a leading !, because an ignored file cannot be taken back",
  }),
);

/** @hime5 vpa-textlint.settings.switches-schema */
const SwitchesSchema = Schema.Record(
  Schema.String,
  Schema.declare(isSwitch, { expected: "true, false or options" }),
);

/** @hime5 vpa-textlint.settings.switched-by */
const SWITCHED_BY = { presets: "rules", filterModules: "filters" } as const;

const namesIn = (named: Readonly<Record<string, unknown>> = {}): readonly string[] =>
  Rec.keys(named);

const unnamedIn = (settings: TextlintSettings): readonly Schema.FilterIssue[] =>
  pipe(
    Rec.toEntries(SWITCHED_BY),
    Arr.flatMap(([registered, switches]) =>
      pipe(
        namesIn(settings[registered]),
        Arr.difference(namesIn(settings[switches])),
        Arr.map((name) => ({
          path: [registered, name],
          issue: `Expected a module that ${switches} names, with false to keep it off`,
        })),
      ),
    ),
  );

/** @hime5 vpa-textlint.settings.settings */
export const SettingsSchema: Schema.Codec<TextlintSettings> = Schema.Struct({
  rules: Schema.optionalKey(SwitchesSchema),
  filters: Schema.optionalKey(SwitchesSchema),
  presets: optionalRecordOf(
    Schema.declare(isPreset, { expected: "a textlint preset with rules and rulesConfig" }),
  ),
  filterModules: optionalRecordOf(
    Schema.declare(isFilter, { expected: "a textlint filter rule, which is a function" }),
  ),
  ignores: IgnoredGlobSchema.pipe(Schema.Array, Schema.optionalKey),
  reportUnusedDirectives: Schema.optionalKey(Schema.Boolean),
}).check(Schema.makeFilter(unnamedIn));

export type Settings = typeof SettingsSchema.Type;
