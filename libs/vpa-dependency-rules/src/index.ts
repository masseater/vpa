import { defineTool } from "@r_masseater/vpa";

import manifest from "#package.json" with { type: "json" };

import { dependencyRulesCheck } from "./check.ts";
import { SettingsSchema } from "./settings.ts";

/** @hime5 vpa-dependency-rules.index.dependency-rules */
export const dependencyRules = defineTool({
  key: "dependencyRules",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  check: dependencyRulesCheck,
});

export type { AllowedDependencies, Settings } from "./settings.ts";
