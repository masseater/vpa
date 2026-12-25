import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { COMMANDS, commitlintCheck } from "./commands.ts";
import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly commitlint?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-commitlint.index.tool */
const TOOL = defineTool({
  key: "commitlint",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.commitlintrc*", "**/commitlint.config.*"],
  ownManifestKeys: ["commitlint"],
  check: commitlintCheck,
  commands: COMMANDS,
});

/** @hime5 vpa-commitlint.index.commitlint */
const COMMITLINT = { ...TOOL, task: { ...TOOL.task, cache: false } } as const;

/** @stability experimental */
export const commitlint = (): typeof COMMITLINT => COMMITLINT;
