import { Array as Arr, Effect, Option, Predicate, Schema, SchemaIssue, SchemaParser } from "effect";
import type { SchemaAST } from "effect";

import { IgnoresSchema, OverridesSchema, RulesSchema, pluginsSchemaOf } from "./settings.ts";
import type { Fields, LintSettings, RuleMeta } from "./settings.ts";

const basesOf = (input: unknown): readonly unknown[] => {
  if (Predicate.hasProperty(input, "extends") && Arr.isArray(input.extends)) {
    return input.extends;
  }
  return [];
};

/** @internal */
export const settingsSchemaOf = <Rule extends RuleMeta, Own extends Fields>(
  own: Schema.Struct<Own>,
): Schema.Codec<LintSettings<Rule, Schema.Struct.Type<Own>>, unknown> => {
  const layer = Schema.Struct({
    ...own.fields,
    extends: Schema.Unknown.pipe(Schema.Array, Schema.optionalKey),
    plugins: Schema.optionalKey(pluginsSchemaOf<Rule>()),
    rules: Schema.optionalKey(RulesSchema),
    overrides: Schema.optionalKey(OverridesSchema),
    ignores: Schema.optionalKey(IgnoresSchema),
  });
  const isLayer = Schema.is(layer);
  const isSettings = (value: unknown): value is LintSettings<Rule, Schema.Struct.Type<Own>> =>
    isLayer(value);
  const decode = (
    input: unknown,
    options: SchemaAST.ParseOptions,
  ): Effect.Effect<LintSettings<Rule, Schema.Struct.Type<Own>>, SchemaIssue.Issue> => {
    const bases = Effect.forEach(
      basesOf(input),
      (base, index) =>
        Effect.mapError(
          decode(base, options),
          (issue) => new SchemaIssue.Pointer(["extends", index], issue),
        ),
      { concurrency: 1 },
    );
    return SchemaParser.decodeUnknownEffect(layer)(input, options).pipe(
      Effect.andThen(bases),
      Effect.as(input),
      Effect.filterOrFail(
        isSettings,
        (value) => new SchemaIssue.InvalidType(layer.ast, Option.some(value)),
      ),
    );
  };
  return Schema.declareConstructor<LintSettings<Rule, Schema.Struct.Type<Own>>, unknown>()(
    [],
    () => (input, _self, options) => decode(input, options),
  );
};
