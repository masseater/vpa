import { Schema } from "effect";

/** Name of a tool to download, optionally as owner and repository. */
const ToolName = Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*(?:\/[\w.-]+)?$/u));

/** Operating system and CPU pair that a release asset is built for. */
const Platform = Schema.String.check(Schema.isPattern(/^(?:linux|darwin|win32)-(?:x64|arm64)$/u));

/** Release version of a tool, starting with a digit. */
const Version = Schema.String.check(Schema.isPattern(/^\d[\w.+-]*$/u));

/** File name of an executable a tool provides. */
const BinaryName = Schema.String.check(Schema.isPattern(/^[\w][\w.-]*$/u));

/** File name of a release asset, which may hold placeholders in braces. */
const AssetFile = Schema.String.check(Schema.isPattern(/^[\w{}][\w.{}+-]*$/u));

/** Executables a tool provides, at least one. */
const BinaryNames = Schema.NonEmptyArray(BinaryName);

/**
 * Where a tool's releases come from: version, download base, executables and assets per platform.
 */
const ToolSourceSchema = Schema.Struct({
  version: Version,
  base: Schema.optional(Schema.String),
  bin: Schema.optional(BinaryNames),
  assets: Schema.optional(Schema.Record(Platform, AssetFile)),
});

/** Config section mapping each downloaded tool to its source. */
export const ToolsSectionSchema = Schema.Record(ToolName, ToolSourceSchema);

/** Tools section as written in vite.config.ts. */
export type ToolsSection = typeof ToolsSectionSchema.Encoded;
