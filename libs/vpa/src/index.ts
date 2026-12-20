export { defineConfig } from "./define-config.ts";
export { defineTool } from "./tool.ts";
export type {
  InstallRun,
  PackageManifest,
  Task,
  Tool,
  ToolCommand,
  ToolContext,
  ToolDefinition,
  ToolError,
  ToolRun,
  InstallServices,
  ToolServices,
  ToolCli,
  ToolCommandLine,
} from "./tool.ts";
export { mergeOutcomes, summaryOf } from "./diagnostic.ts";
export type { Finding, Outcome } from "./diagnostic.ts";
export { VpaError, checksFailed, configMissing, toolFailed } from "./errors.ts";
export { listGitFiles } from "./git.ts";
export { installAll, installIn, runVpa } from "./install.ts";
export { loadConfig } from "./load-settings.ts";
