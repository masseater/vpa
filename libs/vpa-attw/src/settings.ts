import { Schema } from "effect";

/** @hime5 vpa-attw.settings.resolution-kind */
const ResolutionKind = Schema.Literals(["node10", "node16-cjs", "node16-esm", "bundler"]);

/** @hime5 vpa-attw.settings.problem-kind */
const ProblemKind = Schema.Literals([
  "NoResolution",
  "UntypedResolution",
  "FalseESM",
  "FalseCJS",
  "CJSResolvesToESM",
  "NamedExports",
  "FallbackCondition",
  "FalseExportDefault",
  "MissingExportEquals",
  "InternalResolutionError",
  "UnexpectedModuleSyntax",
  "CJSOnlyExportsDefault",
]);

/** @hime5 vpa-attw.settings.settings */
export const SettingsSchema = Schema.Struct({
  ignoreResolutions: ResolutionKind.pipe(Schema.Array, Schema.optional),
  ignoreProblems: ProblemKind.pipe(Schema.Array, Schema.optional),
});

export type Settings = typeof SettingsSchema.Type;

declare module "vite" {
  interface UserConfig {
    readonly attw?: typeof SettingsSchema.Encoded;
  }
}
