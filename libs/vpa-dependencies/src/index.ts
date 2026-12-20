import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { install } from "./install.ts";
import { SettingsSchema } from "./settings.ts";

export const dependencies = defineTool({
  key: "dependencies",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  install,
});

export { unlinkedTools } from "./install-tools/linked-check.ts";
export type { Settings } from "./settings.ts";
