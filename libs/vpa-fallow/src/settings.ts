import { Schema } from "effect";

/** @hime5 vpa-fallow.settings.settings */
export const SettingsSchema = Schema.Record(Schema.String, Schema.Unknown);

export type Settings = typeof SettingsSchema.Type;

declare module "vite" {
  interface UserConfig {
    readonly fallow?: typeof SettingsSchema.Encoded;
  }
}
