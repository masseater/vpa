import { Array as Arr, Schema } from "effect";

import { PLATFORMS } from "./operating-system.ts";

/** @hime5 vpa-dependencies.settings.tool-name */
const ToolName = Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*(?:\/[\w.-]+)?$/u));

/** @hime5 vpa-dependencies.settings.platform */
const Platform = Schema.String.check(
  Schema.makeFilter((name) => Arr.contains<string>(PLATFORMS, name), {
    expected: `one of ${Arr.join(PLATFORMS, ", ")}`,
  }),
);

/** @hime5 vpa-dependencies.settings.version */
const Version = Schema.String.check(Schema.isPattern(/^\d[\w.+-]*$/u));

/** @hime5 vpa-dependencies.settings.binary-name */
const BinaryName = Schema.String.check(Schema.isPattern(/^[\w][\w.-]*$/u));

/** @hime5 vpa-dependencies.settings.asset-file */
const AssetFile = Schema.String.check(Schema.isPattern(/^[\w{}][\w.{}+-]*$/u));

/**
 * @hime5 vpa-dependencies.settings.sha256
 * @internal
 */
export const Sha256 = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u));

/** @hime5 vpa-dependencies.settings.binary-names */
const BinaryNames = Schema.NonEmptyArray(BinaryName);

/** @hime5 vpa-dependencies.settings.tool-source */
const ToolSource = Schema.Struct({
  version: Version,
  base: Schema.optional(Schema.String),
  bin: Schema.optional(BinaryNames),
  assets: Schema.optional(Schema.Record(Platform, AssetFile)),
  sha256: Schema.optional(Schema.Record(Platform, Sha256)),
});

/** @hime5 vpa-dependencies.settings.settings */
export const SettingsSchema = Schema.Record(ToolName, ToolSource);

export type Settings = typeof SettingsSchema.Type;
