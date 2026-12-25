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
  takes: "nothing",
  fixes: false,
  check: commitlintCheck,
  commands: COMMANDS,
});

/** @hime5 vpa-commitlint.index.commitlint */
const COMMITLINT = {
  key: TOOL.key,
  name: TOOL.name,
  settings: TOOL.settings,
  get task(): Readonly<{ command: string; cache: false }> {
    return { ...TOOL.task, cache: false };
  },
};

/** @stability experimental */
export const commitlint = (): Readonly<typeof COMMITLINT> => COMMITLINT;
