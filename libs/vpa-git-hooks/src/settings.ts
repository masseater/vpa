import { Schema } from "effect";

/** @hime5 vpa-git-hooks.settings.commands */
const Commands = Schema.String.pipe(Schema.Array, Schema.optional);

/** @hime5 vpa-git-hooks.settings.settings */
export const SettingsSchema = Schema.Struct({
  "applypatch-msg": Commands,
  "commit-msg": Commands,
  "post-applypatch": Commands,
  "post-checkout": Commands,
  "post-commit": Commands,
  "post-merge": Commands,
  "post-rewrite": Commands,
  "pre-applypatch": Commands,
  "pre-auto-gc": Commands,
  "pre-commit": Commands,
  "pre-merge-commit": Commands,
  "pre-push": Commands,
  "pre-rebase": Commands,
  "prepare-commit-msg": Commands,
});

export type Settings = typeof SettingsSchema.Type;

declare module "vite" {
  interface UserConfig {
    readonly gitHooks?: typeof SettingsSchema.Encoded;
  }
}
