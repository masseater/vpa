import { Schema } from "effect";

/** @hime5 vite-plus-adopt.tools.tool-name */
const ToolName = Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*(?:\/[\w.-]+)?$/u));

/** @hime5 vite-plus-adopt.tools.platform */
const Platform = Schema.String.check(Schema.isPattern(/^(?:linux|darwin|win32)-(?:x64|arm64)$/u));

/** @hime5 vite-plus-adopt.tools.version */
const Version = Schema.String.check(Schema.isPattern(/^\d[\w.+-]*$/u));

/** @hime5 vite-plus-adopt.tools.binary-name */
const BinaryName = Schema.String.check(Schema.isPattern(/^[\w][\w.-]*$/u));

/** @hime5 vite-plus-adopt.tools.asset-file */
const AssetFile = Schema.String.check(Schema.isPattern(/^[\w{}][\w.{}+-]*$/u));

/** @hime5 vite-plus-adopt.tools.binary-names */
const BinaryNames = Schema.NonEmptyArray(BinaryName);

/** @hime5 vite-plus-adopt.tools.tool-source-schema */
const ToolSourceSchema = Schema.Struct({
  version: Version,
  base: Schema.optional(Schema.String),
  bin: Schema.optional(BinaryNames),
  assets: Schema.optional(Schema.Record(Platform, AssetFile)),
});

/** @hime5 vite-plus-adopt.tools.section-schema */
export const ToolsSectionSchema = Schema.Record(ToolName, ToolSourceSchema);

export type ToolsSection = typeof ToolsSectionSchema.Encoded;
