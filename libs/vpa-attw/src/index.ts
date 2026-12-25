import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { attwCheck } from "./attw-check.ts";
import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly attw?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-attw.index.attw */
const ATTW = defineTool({
  key: "attw",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  takes: "pathspecs",
  fixes: false,
  check: attwCheck,
});

/** @stability experimental */
export const attw = (): typeof ATTW => ATTW;
