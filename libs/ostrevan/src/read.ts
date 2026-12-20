import { DEPENDENCY_SECTIONS } from "@r_masseater/node-repo/kestrion";
import { Schema } from "effect";

export const DependencyFieldSchema = Schema.Literals(DEPENDENCY_SECTIONS).annotate({
  identifier: "DependencyField",
});

/** @hime5 ostrevan.read.dependency */
export const DependencySchema = Schema.Struct({
  manifest: Schema.String,
  field: DependencyFieldSchema,
  name: Schema.String,
  specifier: Schema.String,
}).annotate({ identifier: "Dependency" });

export type Dependency = typeof DependencySchema.Type;

/** @hime5 ostrevan.read.dependencies */
export const DependenciesSchema = Schema.Struct({
  dependencies: Schema.Array(DependencySchema),
}).annotate({ identifier: "Dependencies" });

export type Dependencies = typeof DependenciesSchema.Type;
