import type {
  TextlintKernelFilterRule,
  TextlintKernelPlugin,
  TextlintKernelRule,
} from "@textlint/kernel";
import { Array as Arr, Predicate, Record as Rec, Schema, String as Str, pipe } from "effect";

type Rule = TextlintKernelRule["rule"];

type Filter = TextlintKernelFilterRule["rule"];

type Plugin = TextlintKernelPlugin["plugin"];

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

/** @hime5 vpa-textlint.settings.textlint-switches */
interface TextlintSwitches {
  readonly rules?: Switches;
  readonly filters?: Switches;
  readonly plugins?: Switches | readonly string[];
}

/** @hime5 vpa-textlint.settings.pass-settings */
export interface PassSettings extends TextlintSwitches {
  readonly presets?: Readonly<Record<string, TextlintPreset>>;
  readonly filterModules?: Readonly<Record<string, Filter>>;
  readonly pluginModules?: Readonly<Record<string, Plugin>>;
}

/** @hime5 vpa-textlint.settings.textlint-source */
export interface TextlintSource extends TextlintSwitches {
  readonly files: readonly string[];
}

/** @hime5 vpa-textlint.settings.textlint-settings */
export interface TextlintSettings extends PassSettings {
  readonly ignores?: readonly string[];
  readonly reportUnusedDirectives?: boolean;
  readonly sources?: readonly TextlintSource[];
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

const isPlugin = (value: unknown): value is Plugin =>
  Predicate.hasProperty(value, "Processor") && Predicate.isFunction(value.Processor);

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

/** @hime5 vpa-textlint.settings.switch-fields */
const SWITCH_FIELDS = {
  rules: Schema.optionalKey(SwitchesSchema),
  filters: Schema.optionalKey(SwitchesSchema),
  plugins: Schema.optionalKey(Schema.Union([Schema.Array(Schema.String), SwitchesSchema])),
};

/** @hime5 vpa-textlint.settings.source-schema */
const SourceSchema = Schema.Struct({
  ...SWITCH_FIELDS,
  files: Schema.Array(Schema.NonEmptyString).check(Schema.isNonEmpty()),
});

/** @hime5 vpa-textlint.settings.switched-by */
const SWITCHED_BY = {
  presets: "rules",
  filterModules: "filters",
  pluginModules: "plugins",
} as const;

/** @hime5 vpa-textlint.settings.named */
type Named = Readonly<Record<string, unknown>> | readonly string[];

/** @internal */
export const isNames = (named: Named): named is readonly string[] => Arr.isArray(named);

const namesIn = (named: Named = []): readonly string[] => {
  if (isNames(named)) {
    return named;
  }
  return Rec.keys(named);
};

const unnamedIn = (settings: TextlintSettings): readonly Schema.FilterIssue[] =>
  pipe(
    Rec.toEntries(SWITCHED_BY),
    Arr.flatMap(([registered, switches]) => {
      const named = pipe(
        [settings, ...(settings.sources ?? [])],
        Arr.flatMap((pass) => namesIn(pass[switches])),
      );
      return pipe(
        namesIn(settings[registered]),
        Arr.difference(named),
        Arr.map((name) => ({
          path: [registered, name],
          issue: `Expected a module that ${switches} names, with false to keep it off`,
        })),
      );
    }),
  );

/** @hime5 vpa-textlint.settings.settings */
export const SettingsSchema: Schema.Codec<TextlintSettings> = Schema.Struct({
  ...SWITCH_FIELDS,
  presets: optionalRecordOf(
    Schema.declare(isPreset, { expected: "a textlint preset with rules and rulesConfig" }),
  ),
  filterModules: optionalRecordOf(
    Schema.declare(isFilter, { expected: "a textlint filter rule, which is a function" }),
  ),
  pluginModules: optionalRecordOf(
    Schema.declare(isPlugin, { expected: "a textlint plugin with a Processor" }),
  ),
  ignores: IgnoredGlobSchema.pipe(Schema.Array, Schema.optionalKey),
  reportUnusedDirectives: Schema.optionalKey(Schema.Boolean),
  sources: SourceSchema.pipe(Schema.Array, Schema.optionalKey),
}).check(Schema.makeFilter(unnamedIn));

export type Settings = typeof SettingsSchema.Type;
