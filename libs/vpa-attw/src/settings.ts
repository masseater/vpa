import { Schema } from "effect";

/** @hime5 vpa-attw.settings.settings */
export const SettingsSchema = Schema.Record(Schema.String, Schema.Never);

export type Settings = typeof SettingsSchema.Type;
