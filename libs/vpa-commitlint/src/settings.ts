import type { UserConfig as CommitlintConfig } from "@commitlint/types";
import { Predicate, Schema } from "effect";

/** @hime5 vpa-commitlint.settings.settings */
export const SettingsSchema = Schema.declare(
  (input: unknown): input is Readonly<CommitlintConfig> => Predicate.isObject(input),
);

export type Settings = typeof SettingsSchema.Type;

declare module "vite" {
  interface UserConfig {
    readonly commitlint?: typeof SettingsSchema.Encoded;
  }
}
