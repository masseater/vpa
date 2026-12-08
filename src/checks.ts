import { dependenciesCheck } from "#/check-repository/index.ts";
import { commitlintCheck, textlintCheck } from "#/check-text/index.ts";
import type { NamedCheck } from "#/check/index.ts";
import { ADOPTED_TOOLS, withLeftoverConfigs } from "#/find-leftover-configs/index.ts";
import { toolsLinkedCheck } from "#/install-tools/index.ts";
import { fallowCheck } from "#/run-fallow/index.ts";
import { h56mCheck } from "#/scan-secrets/index.ts";

/**
 * Ordered repository checks the adopt command runs, each wrapped to also report leftover configs of
 * tools it replaces.
 * @hime5 vite-plus-adopt.checks.checks
 */
export const CHECKS: readonly NamedCheck[] = [
  { name: "h56m", run: h56mCheck },
  { name: "commitlint", run: withLeftoverConfigs(ADOPTED_TOOLS.commitlint, commitlintCheck) },
  { name: "dependencies", run: dependenciesCheck },
  { name: "textlint", run: withLeftoverConfigs(ADOPTED_TOOLS.textlint, textlintCheck) },
  { name: "fallow", run: withLeftoverConfigs(ADOPTED_TOOLS.fallow, fallowCheck) },
  { name: "tools", run: toolsLinkedCheck },
];
