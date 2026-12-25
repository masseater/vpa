import { defineInstaller } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { install } from "./install.ts";
import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly dependencies?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-dependencies.index.dependencies */
const DEPENDENCIES = defineInstaller({
  key: "dependencies",
  manifest,
  settings: SettingsSchema,
  install,
});

/** @stability experimental */
export const dependencies = (): typeof DEPENDENCIES => DEPENDENCIES;

export { unlinkedTools } from "./install-tools/index.ts";
