import { DEPENDENCY_SECTIONS } from "@r_masseater/node-repo/kestrion";
import { Schema } from "effect";

/** @hime5 vpa-dependency-rules.settings.field */
const FieldSchema = Schema.Literals(DEPENDENCY_SECTIONS);

/** @hime5 vpa-dependency-rules.settings.globs */
const GlobsSchema = Schema.Array(Schema.String);

/** @hime5 vpa-dependency-rules.settings.allowed-dependencies */
const AllowedDependenciesSchema = Schema.Struct({
  workspaces: GlobsSchema,
  dependencies: GlobsSchema,
  fields: FieldSchema.pipe(Schema.Array, Schema.optional),
});

export type AllowedDependencies = typeof AllowedDependenciesSchema.Type;

/** @hime5 vpa-dependency-rules.settings.reasons */
const ReasonsSchema = Schema.Record(Schema.String, GlobsSchema);

/** @hime5 vpa-dependency-rules.settings.settings */
export const SettingsSchema = Schema.Struct({
  allowed: Schema.Record(Schema.String, AllowedDependenciesSchema).pipe(Schema.optional),
  banned: ReasonsSchema.pipe(Schema.optional),
  exactDependencies: ReasonsSchema.pipe(Schema.optional),
});

export type Settings = typeof SettingsSchema.Type;

declare module "vite" {
  interface UserConfig {
    readonly dependencyRules?: typeof SettingsSchema.Encoded;
  }
}
