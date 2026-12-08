import type { UserConfig as CommitlintUserConfig } from "@commitlint/types";
import type { H56mConfig } from "@r_masseater/h56m";
import type { TextlintRcConfig } from "@textlint/config-loader";
import type {
  TextlintKernelFilterRule,
  TextlintKernelPlugin,
  TextlintKernelRule,
} from "@textlint/kernel";

import type { DependencyField } from "#/workspace.ts";

import type { GitHooksSection } from "./git-hooks.ts";
import type { SkillsSection } from "./skills.ts";
import type { ToolsSection } from "./tools.ts";

/** @hime5 vite-plus-adopt.types.commitlint-config */
export interface CommitlintConfig extends Readonly<CommitlintUserConfig> {}

/** @hime5 vite-plus-adopt.types.textlint-rule-options */
export type TextlintRuleOptions = NonNullable<TextlintKernelRule["options"]>;

/** @hime5 vite-plus-adopt.types.textlint-preset */
export interface TextlintPreset {
  readonly rules: Readonly<Record<string, TextlintKernelRule["rule"]>>;
  readonly rulesConfig: Readonly<Record<string, TextlintRuleOptions>>;
}

/** @hime5 vite-plus-adopt.types.textlint-source */
export interface TextlintSource extends TextlintRcConfig {
  readonly files: readonly string[];
}

/** @hime5 vite-plus-adopt.types.textlint-config */
export interface TextlintConfig extends TextlintRcConfig {
  readonly ignores?: readonly string[];
  readonly presets?: Readonly<Record<string, TextlintPreset>>;
  readonly filterModules?: Readonly<Record<string, TextlintKernelFilterRule["rule"]>>;
  readonly pluginModules?: Readonly<Record<string, TextlintKernelPlugin["plugin"]>>;
  readonly reportUnusedDirectives?: boolean;
  readonly sources?: readonly TextlintSource[];
}

/** @hime5 vite-plus-adopt.types.fallow-config */
export type FallowConfig = Readonly<Record<string, unknown>>;

/** @hime5 vite-plus-adopt.types.manifest-field */
export type ManifestField = DependencyField;

/** @hime5 vite-plus-adopt.types.allowed-dependencies */
export interface AllowedDependencies {
  readonly workspaces: readonly string[];
  readonly dependencies: readonly string[];
  readonly fields?: readonly ManifestField[];
}

/** @hime5 vite-plus-adopt.types.dependency-rules */
export interface DependencyRules {
  readonly allowed?: Readonly<Record<string, AllowedDependencies>>;
  readonly banned?: Readonly<Record<string, readonly string[]>>;
  readonly exactDependencies?: Readonly<Record<string, readonly string[]>>;
}

/** @hime5 vite-plus-adopt.types.tool-sections */
export interface ToolSections {
  readonly commitlint?: CommitlintConfig;
  readonly dependencyRules?: DependencyRules;
  readonly fallow?: FallowConfig;
  readonly gitHooks?: GitHooksSection;
  readonly h56m?: H56mConfig;
  readonly skills?: SkillsSection;
  readonly textlint?: TextlintConfig;
  readonly tools?: ToolsSection;
}

declare module "vite" {
  interface UserConfig extends ToolSections {}
}

/** @hime5 vite-plus-adopt.types.tool-section */
export type ToolSection = keyof ToolSections;
