import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { SettingsSchema } from "./settings.ts";
import { textlintCheck } from "./text-checks.ts";

/** @hime5 vpa-textlint.index.textlint */
export const textlint = defineTool({
  key: "textlint",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.textlintrc*", "**/.textlintignore"],
  ownManifestKeys: ["textlint"],
  check: textlintCheck,
});

export type { Settings } from "./settings.ts";
