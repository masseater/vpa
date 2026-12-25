import { Predicate, Schema, SchemaParser } from "effect";
import type { Effect, SchemaIssue } from "effect";

/** @hime5 vpa-lintframe.settings.scope */
export type Scope = "file" | "repository";

/** @hime5 vpa-lintframe.settings.rule-options */
export type RuleOptions = Readonly<Record<string, unknown>>;

/** @hime5 vpa-lintframe.settings.rule-entry */
export type RuleEntry = "off" | "error" | readonly ["error", RuleOptions];

/** @hime5 vpa-lintframe.settings.rule-meta */
export interface RuleMeta {
  readonly meta: {
    readonly description: string;
    readonly readsOtherFiles?: boolean;
  };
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

const isRuleMeta = (value: unknown): value is RuleMeta =>
  Predicate.hasProperty(value, "meta") &&
  Predicate.hasProperty(value.meta, "description") &&
  Predicate.isString(value.meta.description);

/** @hime5 vpa-lintframe.settings.rule-options-schema */
const RuleOptionsSchema = Schema.Record(Schema.String, Schema.Unknown);

/** @hime5 vpa-lintframe.settings.error-with-options */
const ErrorWithOptionsSchema = Schema.Tuple([Schema.Literal("error"), RuleOptionsSchema]);

/** @hime5 vpa-lintframe.settings.rule-entry-schema */
const RuleEntrySchema = Schema.Union([Schema.Literals(["off", "error"]), ErrorWithOptionsSchema]);

/**
 * @hime5 vpa-lintframe.settings.rules-schema
 * @internal
 */
export const RulesSchema = Schema.Record(Schema.String, RuleEntrySchema);

/** @hime5 vpa-lintframe.settings.globs */
const GlobsSchema = Schema.Array(Schema.String);

/** @hime5 vpa-lintframe.settings.override-schema */
const OverrideSchema = Schema.Struct({ files: GlobsSchema, rules: RulesSchema });

/**
 * @hime5 vpa-lintframe.settings.overrides-schema
 * @internal
 */
export const OverridesSchema = Schema.Array(OverrideSchema);

/**
 * @hime5 vpa-lintframe.settings.ignores-schema
 * @internal
 */
export const IgnoresSchema = GlobsSchema;

/** @hime5 vpa-lintframe.settings.native-plugin-schema */
const NativePluginSchema = Schema.Struct({ native: Schema.String });

/** @internal */
export const pluginsSchemaOf = <Rule extends RuleMeta>(): Schema.Codec<
  Readonly<Record<string, Plugin<Rule> | NativePlugin>>,
  Readonly<Record<string, unknown>>
> => {
  const rule = Schema.declare((value: unknown): value is Rule => isRuleMeta(value), {
    message: "ルールの meta.description に説明を書く",
  });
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
