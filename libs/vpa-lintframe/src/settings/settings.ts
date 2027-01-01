import { Array as Arr, Predicate, Schema, SchemaAST, SchemaParser } from "effect";
import type { Effect, SchemaIssue } from "effect";

/** @hime5 vpa-lintframe.settings.scope */
export type Scope = "file" | "repository";

/** @hime5 vpa-lintframe.settings.rule-options */
export type RuleOptions = Readonly<Record<string, unknown>>;

/** @hime5 vpa-lintframe.settings.rule-entry */
export type RuleEntry = "off" | "error" | readonly ["error", RuleOptions];

/** @hime5 vpa-lintframe.settings.fields */
export type Fields = Readonly<Record<string, Schema.Codec<unknown, unknown>>>;

/** @hime5 vpa-lintframe.settings.rule-meta */
export interface RuleMeta {
  readonly meta: {
    readonly description: string;
    readonly readsOtherFiles?: boolean;
    readonly extensions?: readonly string[];
  };
  readonly options?: Schema.Struct<Fields>;
}

export interface Plugin<Rule> {
  readonly rules: Readonly<Record<string, Rule>>;
}

/** @hime5 vpa-lintframe.settings.native-plugin */
export interface NativePlugin {
  readonly native: string;
}

/** @hime5 vpa-lintframe.settings.override */
export interface Override {
  readonly files: readonly string[];
  readonly rules: Readonly<Record<string, RuleEntry>>;
}

export interface Vocabulary<Rule> {
  readonly plugins?: Readonly<Record<string, Plugin<Rule> | NativePlugin>>;
  readonly rules?: Readonly<Record<string, RuleEntry>>;
  readonly overrides?: readonly Override[];
  readonly ignores?: readonly string[];
}

export type LintSettings<Rule, Own> = Own &
  Vocabulary<Rule> & {
    readonly extends?: readonly LintSettings<Rule, Own>[];
  };

const isDescribed = (value: unknown): boolean =>
  Predicate.hasProperty(value, "meta") &&
  Predicate.hasProperty(value.meta, "description") &&
  Predicate.isString(value.meta.description);

const isStruct = (value: unknown): boolean =>
  Schema.isSchema(value) &&
  Predicate.hasProperty(value, "fields") &&
  SchemaAST.isObjects(value.ast) &&
  Arr.isReadonlyArrayEmpty(value.ast.indexSignatures);

const declaresOptions = (value: unknown): boolean =>
  !Predicate.hasProperty(value, "options") || isStruct(value.options);

/** @hime5 vpa-lintframe.settings.rule-options-schema */
const RuleOptionsSchema = Schema.Record(Schema.String, Schema.Unknown);

/** @hime5 vpa-lintframe.settings.error-with-options */
const ErrorWithOptionsSchema = Schema.Tuple([Schema.Literal("error"), RuleOptionsSchema]);

/** @hime5 vpa-lintframe.settings.rule-entry-schema */
const RuleEntrySchema = Schema.Union([Schema.Literals(["off", "error"]), ErrorWithOptionsSchema]);

/** @hime5 vpa-lintframe.settings.rules-schema */
const RulesSchema = Schema.Record(Schema.String, RuleEntrySchema);

/** @hime5 vpa-lintframe.settings.globs */
const GlobsSchema = Schema.Array(Schema.String);

/** @hime5 vpa-lintframe.settings.override-schema */
const OverrideSchema = Schema.Struct({ files: GlobsSchema, rules: RulesSchema });

/** @hime5 vpa-lintframe.settings.overrides-schema */
const OverridesSchema = Schema.Array(OverrideSchema);

/** @hime5 vpa-lintframe.settings.native-plugin-schema */
const NativePluginSchema = Schema.Struct({ native: Schema.String });

/** @internal */
export const pluginsSchemaOf = <Rule extends RuleMeta>(): Schema.Codec<
  Readonly<Record<string, Plugin<Rule> | NativePlugin>>,
  Readonly<Record<string, unknown>>
> => {
  const rule = Schema.declare((value: unknown): value is Rule => isDescribed(value), {
    message: "ルールの meta.description に説明を書く",
  }).check(
    Schema.makeFilter(declaresOptions, { message: "ルールの options は Schema.Struct で書く" }),
  );
  const plugin = Schema.Struct({ rules: Schema.Record(Schema.String, rule) });
  const either = Schema.declareConstructor<Plugin<Rule> | NativePlugin, unknown>()(
    [],
    () =>
      (input, _self, options): Effect.Effect<Plugin<Rule> | NativePlugin, SchemaIssue.Issue> => {
        if (Predicate.hasProperty(input, "native")) {
          return SchemaParser.decodeUnknownEffect(NativePluginSchema)(input, options);
        }
        return SchemaParser.decodeUnknownEffect(plugin)(input, options);
      },
  );
  return Schema.Record(Schema.String, either);
};

/** @hime5 vpa-lintframe.settings.shared-fields */
const SHARED_FIELDS = {
  extends: Schema.Unknown.pipe(Schema.Array, Schema.optionalKey),
  rules: Schema.optionalKey(RulesSchema),
  overrides: Schema.optionalKey(OverridesSchema),
  ignores: Schema.optionalKey(GlobsSchema),
};

/** @internal */
export const sharedFieldsOf = <Rule extends RuleMeta>(): typeof SHARED_FIELDS & {
  readonly plugins: Schema.optionalKey<ReturnType<typeof pluginsSchemaOf<Rule>>>;
} => ({ ...SHARED_FIELDS, plugins: Schema.optionalKey(pluginsSchemaOf<Rule>()) });
