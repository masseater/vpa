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

/** Commit message rules as written in vite.config.ts. */
export interface CommitlintConfig extends Readonly<CommitlintUserConfig> {}

/** Settings given to one textlint rule. */
export type TextlintRuleOptions = NonNullable<TextlintKernelRule["options"]>;

/** Bundle of textlint rules with their default settings. */
export interface TextlintPreset {
  readonly rules: Readonly<Record<string, TextlintKernelRule["rule"]>>;
  readonly rulesConfig: Readonly<Record<string, TextlintRuleOptions>>;
}

/** Textlint settings that apply to a chosen set of files. */
export interface TextlintSource extends TextlintRcConfig {
  readonly files: readonly string[];
}

/**
 * Prose lint settings as written in vite.config.ts, with presets, filters, plugins and per-file
 * sources.
 */
export interface TextlintConfig extends TextlintRcConfig {
  readonly ignores?: readonly string[];
  readonly presets?: Readonly<Record<string, TextlintPreset>>;
  readonly filterModules?: Readonly<Record<string, TextlintKernelFilterRule["rule"]>>;
  readonly pluginModules?: Readonly<Record<string, TextlintKernelPlugin["plugin"]>>;
  readonly reportUnusedDirectives?: boolean;
  readonly sources?: readonly TextlintSource[];
}

/** Dead code analysis settings passed through to fallow unchanged. */
export type FallowConfig = Readonly<Record<string, unknown>>;

/** Dependency field of a package.json that a dependency rule can restrict. */
export type ManifestField = DependencyField;

/** Workspaces that may use the listed dependencies, optionally only in some fields. */
export interface AllowedDependencies {
  readonly workspaces: readonly string[];
  readonly dependencies: readonly string[];
  readonly fields?: readonly ManifestField[];
}

/** Which packages each workspace may, must not, or must pin exactly. */
export interface DependencyRules {
  readonly allowed?: Readonly<Record<string, AllowedDependencies>>;
  readonly banned?: Readonly<Record<string, readonly string[]>>;
  readonly exactDependencies?: Readonly<Record<string, readonly string[]>>;
}

/** Every section vite-plus-adopt adds to vite.config.ts, one per tool it runs. */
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
  /** Extends Vite's config type so vite.config.ts accepts the tool sections. */
  interface UserConfig extends ToolSections {}
}

/** Key of one tool's section in vite.config.ts. */
export type ToolSection = keyof ToolSections;
