/** @internal */
export { loadViteConfig } from "#/entities/vite-config/index.ts";
/** @internal */
export type {
  CommitlintConfig,
  DependencyRules,
  FallowConfig,
  GitHooksSection,
  SkillsSection,
  TextlintConfig,
  ToolSections,
} from "#/shared/config/index.ts";
/** @internal */
export { runVpa } from "./vpa.ts";
/** @internal */
export { VpToolsError } from "#/shared/lib/errors.ts";
/** @internal */
export { findCiDrift } from "#/features/sync-ci/index.ts";
/** @internal */
export type { CiDrift } from "#/features/sync-ci/index.ts";
