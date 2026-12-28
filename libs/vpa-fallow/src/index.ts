import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { fallowCheck } from "./fallow-check.ts";
import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly fallow?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-fallow.index.fallow */
const FALLOW = defineTool({
  key: "fallow",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.fallowrc.json*", "**/fallow.toml", "**/.fallow.toml"],
  check: fallowCheck,
});

/** @hime5 vpa-fallow.index.with-arguments */
const WITH_ARGUMENTS: typeof FALLOW = {
  ...FALLOW,
  task: { command: `${FALLOW.task.command} --` },
};

/** @stability experimental */
export const fallow = (): typeof FALLOW => WITH_ARGUMENTS;
