import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { attwCheck } from "./attw-check.ts";
import { SettingsSchema } from "./settings.ts";

export const attw = defineTool({
  key: "attw",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  check: attwCheck,
});

export type { Settings } from "./settings.ts";
