import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { COMMANDS, commitlintCheck } from "./commands.ts";
import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly commitlint?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-commitlint.index.commitlint */
const COMMITLINT = defineTool({
  key: "commitlint",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.commitlintrc*", "**/commitlint.config.*"],
  ownManifestKeys: ["commitlint"],
  check: commitlintCheck,
  commands: COMMANDS,
});

/** @stability experimental */
export const commitlint = (): typeof COMMITLINT => COMMITLINT;
