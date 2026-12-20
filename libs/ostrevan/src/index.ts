import { defineTool } from "@r_masseater/vpa";
import type { LintSettings, Plugin } from "@r_masseater/vpa-lintframe";

import manifest from "#package.json" with { type: "json" };

import { linter } from "./linter.ts";
import type { DependencyRule } from "./linter.ts";

/** @hime5 ostrevan.index.settings */
export type Settings = LintSettings<DependencyRule, unknown>;

/** @hime5 ostrevan.index.dependency-plugin */
export type DependencyPlugin = Plugin<DependencyRule>;

/**
 * @hime5 ostrevan.index.ostrevan
 * @stability experimental
 */
export const ostrevan = defineTool({
  key: "ostrevan",
  manifest,
  module: import.meta.url,
  settings: linter.settings,
  check: linter.check,
});

/** @stability experimental */
export const { defineRule } = linter;

/** @stability experimental */
export const { definePlugin } = linter;

/** @stability experimental */
export const { nativePlugin } = linter;

export type { DependencyRule, RuleFinding, RuleInput } from "./linter.ts";
export { DependenciesSchema, DependencyFieldSchema, DependencySchema } from "./read.ts";
export type { Dependencies, Dependency } from "./read.ts";

declare module "vite" {
  interface UserConfig {
    readonly ostrevan?: Settings;
  }
}
