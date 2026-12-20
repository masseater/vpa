import type { TextlintRcConfig } from "@textlint/config-loader";
import type {
  TextlintKernelFilterRule,
  TextlintKernelPlugin,
  TextlintKernelRule,
} from "@textlint/kernel";
import { Predicate, Schema } from "effect";

export type TextlintRuleOptions = NonNullable<TextlintKernelRule["options"]>;

/** @hime5 vpa-textlint.settings.textlint-preset */
export interface TextlintPreset {
  readonly rules: Readonly<Record<string, TextlintKernelRule["rule"]>>;
  readonly rulesConfig: Readonly<Record<string, TextlintRuleOptions>>;
}

/** @hime5 vpa-textlint.settings.textlint-source */
export interface TextlintSource extends TextlintRcConfig {
  readonly files: readonly string[];
}

/** @hime5 vpa-textlint.settings.textlint-settings */
export interface TextlintSettings extends TextlintRcConfig {
  readonly ignores?: readonly string[];
  readonly presets?: Readonly<Record<string, TextlintPreset>>;
  readonly filterModules?: Readonly<Record<string, TextlintKernelFilterRule["rule"]>>;
  readonly pluginModules?: Readonly<Record<string, TextlintKernelPlugin["plugin"]>>;
  readonly reportUnusedDirectives?: boolean;
  readonly sources?: readonly TextlintSource[];
}

/** @hime5 vpa-textlint.settings.settings */
export const SettingsSchema = Schema.declare((input: unknown): input is TextlintSettings =>
  Predicate.isObject(input),
);

export type Settings = typeof SettingsSchema.Type;

declare module "vite" {
  interface UserConfig {
    readonly textlint?: typeof SettingsSchema.Encoded;
  }
}
