import type { UserConfig as CommitlintConfig } from "@commitlint/types";
import { Predicate, Schema } from "effect";

type Given<Key extends keyof CommitlintConfig> = NonNullable<CommitlintConfig[Key]>;

/** @hime5 vpa-commitlint.settings.rules */
const Rules = Schema.declare((input): input is Given<"rules"> => Predicate.isObject(input));

/** @hime5 vpa-commitlint.settings.parser-preset */
const ParserPreset = Schema.declare((input): input is Exclude<Given<"parserPreset">, string> =>
  Predicate.isObject(input),
);

/** @hime5 vpa-commitlint.settings.ignore */
const Ignore = Schema.declare((input): input is Given<"ignores">[number] =>
  Predicate.isFunction(input),
);

/** @hime5 vpa-commitlint.settings.plugin */
const Plugin = Schema.declare((input): input is Exclude<Given<"plugins">[number], string> =>
  Predicate.isObject(input),
);

/** @hime5 vpa-commitlint.settings.prompt */
const Prompt = Schema.declare((input): input is Given<"prompt"> => Predicate.isObject(input));

/** @hime5 vpa-commitlint.settings.names */
const Names = Schema.String.pipe(Schema.Array, Schema.mutable);

/** @hime5 vpa-commitlint.settings.ignores */
const Ignores = Ignore.pipe(Schema.Array, Schema.mutable);

/** @hime5 vpa-commitlint.settings.plugins */
const Plugins = Schema.Union([Schema.String, Plugin]).pipe(Schema.Array, Schema.mutable);

/** @hime5 vpa-commitlint.settings.settings */
export const SettingsSchema = Schema.Struct({
  extends: Schema.optionalKey(Schema.Union([Schema.String, Names])),
  formatter: Schema.optionalKey(Schema.String),
  rules: Schema.optionalKey(Rules),
  parserPreset: Schema.optionalKey(Schema.Union([Schema.String, ParserPreset])),
  ignores: Schema.optionalKey(Ignores),
  defaultIgnores: Schema.optionalKey(Schema.Boolean),
  plugins: Schema.optionalKey(Plugins),
  helpUrl: Schema.optionalKey(Schema.String),
  prompt: Schema.optionalKey(Prompt),
});

export type Settings = typeof SettingsSchema.Type;
