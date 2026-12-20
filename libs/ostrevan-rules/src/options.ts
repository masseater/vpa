import { DependencyFieldSchema } from "@r_masseater/ostrevan";
import type { RuleInput } from "@r_masseater/ostrevan";
import { Effect, Option, Schema } from "effect";

/** @hime5 ostrevan-rules.options.rule-options */
type RuleOptions = RuleInput["options"];

/** @hime5 ostrevan-rules.options.globs */
const GlobsSchema = Schema.Array(Schema.String);

/** @hime5 ostrevan-rules.options.allowance */
const AllowanceSchema = Schema.Struct({
  workspaces: GlobsSchema,
  dependencies: GlobsSchema,
  fields: DependencyFieldSchema.pipe(Schema.Array, Schema.optionalKey),
});

/** @hime5 ostrevan-rules.options.allowance-type */
export type Allowance = typeof AllowanceSchema.Type;

/** @hime5 ostrevan-rules.options.allowed */
export const AllowedSchema = Schema.Record(Schema.String, AllowanceSchema);

/** @hime5 ostrevan-rules.options.reasons */
export const ReasonsSchema = Schema.Record(Schema.String, GlobsSchema);

/** @internal */
export const decodedOptions =
  <Type>(schema: Schema.Codec<Type, unknown>) =>
  (options: RuleOptions): Effect.Effect<Type, Schema.SchemaError> =>
    Schema.decodeEffect(schema)(options);

/** @internal */
export const siblingOptions =
  <Type>(schema: Schema.Codec<Type, unknown>, absent: Type) =>
  (options: Option.Option<RuleOptions>): Effect.Effect<Type, Schema.SchemaError> =>
    Option.match(options, {
      onNone: () => Effect.succeed(absent),
      onSome: decodedOptions(schema),
    });
