import type { Finding, ToolContext, ToolError, ToolRun, ToolServices } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Predicate, Schema, SchemaIssue, SchemaParser } from "effect";
import type { SchemaAST } from "effect";

import { activeRules } from "./active.ts";
import type { ActiveRule } from "./active.ts";
import type { NativeRule } from "./addon/native.ts";
import { checkFiles } from "./check-files.ts";
import type { LintGroup } from "./group.ts";
import { preparedOf } from "./prepare.ts";
import { IgnoresSchema, OverridesSchema, RulesSchema, pluginsSchemaOf } from "./settings.ts";
import type { LintSettings, NativePlugin, Plugin, RuleMeta } from "./settings.ts";

/**
 * @hime5 vpa-lintframe.define-linter.lint-call
 * @stability experimental
 */
export interface LintCall<Rule, Own> {
  readonly root: string;
  readonly groups: readonly LintGroup<Rule>[];
  readonly settings: Own;
}

/**
 * @hime5 vpa-lintframe.define-linter.lint
 * @stability experimental
 */
export type Lint<Rule, Own> = (
  call: LintCall<Rule | NativeRule, Own>,
) => Effect.Effect<readonly Finding[], ToolError, ToolServices>;

/**
 * @hime5 vpa-lintframe.define-linter.own-fields
 * @stability experimental
 */
export type OwnFields = Readonly<Record<string, Schema.Codec<unknown, unknown>>>;

/**
 * @hime5 vpa-lintframe.define-linter.scope
 * @stability experimental
 */
export type Scope = "file" | "repository";

/**
 * @hime5 vpa-lintframe.define-linter.linter-definition
 * @stability experimental
 */
export interface LinterDefinition<Rule extends RuleMeta, Fields extends OwnFields> {
  readonly files: readonly string[];
  readonly scope: Scope;
  readonly settings: Schema.Struct<Fields>;
  readonly lint: Lint<Rule, Schema.Struct.Type<Fields>>;
}

/**
 * @hime5 vpa-lintframe.define-linter.resolve-request
 * @stability experimental
 */
export interface ResolveRequest<Settings> {
  readonly root: string;
  readonly settings: Settings;
  readonly file: string;
}

/**
 * @hime5 vpa-lintframe.define-linter.linter
 * @stability experimental
 */
export interface Linter<Rule extends RuleMeta, Own> {
  readonly settings: Schema.Codec<LintSettings<Rule, Own>, unknown>;
  readonly check: ToolRun<LintSettings<Rule, Own>>;
  readonly defineRule: <Given extends Rule>(rule: Given) => Given;
  readonly definePlugin: (plugin: Plugin<Rule>) => Plugin<Rule>;
  readonly nativePlugin: (module: string) => NativePlugin;
  readonly resolve: (
    request: ResolveRequest<LintSettings<Rule, Own>>,
  ) => Effect.Effect<readonly ActiveRule<Rule | NativeRule>[], ToolError, ToolServices>;
}

const basesOf = (input: unknown): readonly unknown[] => {
  if (Predicate.hasProperty(input, "extends") && Arr.isArray(input.extends)) {
    return input.extends;
  }
  return [];
};

const settingsSchemaOf = <Rule extends RuleMeta, Fields extends OwnFields>(
  own: Schema.Struct<Fields>,
): Schema.Codec<LintSettings<Rule, Schema.Struct.Type<Fields>>, unknown> => {
  const layer = Schema.Struct({
    ...own.fields,
    extends: Schema.Unknown.pipe(Schema.Array, Schema.optionalKey),
    plugins: Schema.optionalKey(pluginsSchemaOf<Rule>()),
    rules: Schema.optionalKey(RulesSchema),
    overrides: Schema.optionalKey(OverridesSchema),
    ignores: Schema.optionalKey(IgnoresSchema),
  });
  const isLayer = Schema.is(layer);
  const isSettings = (value: unknown): value is LintSettings<Rule, Schema.Struct.Type<Fields>> =>
    isLayer(value);
  const decode = (
    input: unknown,
    options: SchemaAST.ParseOptions,
  ): Effect.Effect<LintSettings<Rule, Schema.Struct.Type<Fields>>, SchemaIssue.Issue> => {
    const bases = Effect.forEach(basesOf(input), (base) => decode(base, options), {
      concurrency: 1,
    });
    return SchemaParser.decodeUnknownEffect(layer)(input, options).pipe(
      Effect.andThen(bases),
      Effect.as(input),
      Effect.filterOrFail(
        isSettings,
        (value) => new SchemaIssue.InvalidType(layer.ast, Option.some(value)),
      ),
    );
  };
  return Schema.declareConstructor<LintSettings<Rule, Schema.Struct.Type<Fields>>, unknown>()(
    [],
    () => (input, _self, options) => decode(input, options),
  );
};

/** @stability experimental */
export const defineLinter = <Rule extends RuleMeta, Fields extends OwnFields>(
  definition: LinterDefinition<Rule, Fields>,
): Linter<Rule, Schema.Struct.Type<Fields>> => ({
  settings: settingsSchemaOf<Rule, Fields>(definition.settings),
  check: (context: ToolContext<LintSettings<Rule, Schema.Struct.Type<Fields>>>) =>
    preparedOf({ key: context.key, scope: definition.scope, settings: context.settings }).pipe(
      Effect.flatMap((prepared) =>
        checkFiles({
          files: definition.files,
          scope: definition.scope,
          lint: definition.lint,
          context,
          prepared,
        }),
      ),
    ),
  defineRule: (rule) => rule,
  definePlugin: (plugin) => plugin,
  nativePlugin: (module) => ({ native: module }),
  resolve: ({ settings, file }) =>
    preparedOf({ key: "resolve", scope: definition.scope, settings }).pipe(
      Effect.map((prepared) => activeRules(prepared.folded, prepared.plugins)(file)),
    ),
});
