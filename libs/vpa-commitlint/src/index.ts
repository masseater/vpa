import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { COMMANDS, commitlintCheck } from "./commands.ts";
import { SettingsSchema } from "./settings.ts";

/** @hime5 vpa-commitlint.index.commitlint */
export const commitlint = defineTool({
  key: "commitlint",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.commitlintrc*", "**/commitlint.config.*"],
  ownManifestKeys: ["commitlint"],
  check: commitlintCheck,
  commands: COMMANDS,
});

export type { Settings } from "./settings.ts";
