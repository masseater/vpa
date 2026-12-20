import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { install } from "./install.ts";
import { SettingsSchema } from "./settings.ts";

export const gitHooks = defineTool({
  key: "gitHooks",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  install,
});

export { prePush } from "./pre-push.ts";
export type { Settings } from "./settings.ts";
