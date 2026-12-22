import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { install } from "./install.ts";
import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly skills?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-skills.index.skills */
const SKILLS = defineTool({
  key: "skills",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  install,
});

/** @stability experimental */
export const skills = (): typeof SKILLS => SKILLS;
