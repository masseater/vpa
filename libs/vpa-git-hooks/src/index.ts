import { defineInstaller } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { install } from "./install.ts";
import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly gitHooks?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-git-hooks.index.git-hooks */
const GIT_HOOKS = defineInstaller({
  key: "gitHooks",
  manifest,
  settings: SettingsSchema,
  install,
});

/** @stability experimental */
export const gitHooks = (): typeof GIT_HOOKS => GIT_HOOKS;

export { prePush } from "./pre-push.ts";
