import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { SettingsSchema } from "./settings.ts";
import { textlintCheck } from "./text-checks.ts";

declare module "vite" {
  interface UserConfig {
    readonly textlint?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-textlint.index.textlint */
const TEXTLINT = defineTool({
  key: "textlint",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.textlintrc*", "**/.textlintignore"],
  ownManifestKeys: ["textlint"],
  takes: "pathspecs",
  fixes: true,
  check: textlintCheck,
});

/** @stability experimental */
export const textlint = (): typeof TEXTLINT => TEXTLINT;
