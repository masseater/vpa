import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { install } from "./install.ts";
import { SettingsSchema } from "./settings.ts";

/** @hime5 vpa-skills.index.skills */
export const skills = defineTool({
  key: "skills",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  install,
});

export type { Settings } from "./settings.ts";
