import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { fallowCheck } from "./fallow-check.ts";
import { SettingsSchema } from "./settings.ts";

/** @hime5 vpa-fallow.index.fallow */
export const fallow = defineTool({
  key: "fallow",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.fallowrc.json*", "**/fallow.toml", "**/.fallow.toml"],
  check: fallowCheck,
});

export type { Settings } from "./settings.ts";
