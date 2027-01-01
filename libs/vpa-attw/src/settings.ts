import { Schema } from "effect";

/**
 * @hime5 vpa-attw.settings.default-ignored-resolutions
 * @internal
 */
export const DEFAULT_IGNORED_RESOLUTIONS = ["node10", "node16-cjs"] as const;

/**
 * @hime5 vpa-attw.settings.resolutions
 * @internal
 */
export const RESOLUTIONS = [...DEFAULT_IGNORED_RESOLUTIONS, "node16-esm", "bundler"] as const;

const ResolutionKind = Schema.Literals(RESOLUTIONS);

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
