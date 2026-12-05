import type { NamedCheck } from "#/entities/check/index.ts";
import { dependenciesCheck } from "#/features/check-repository/index.ts";
import { commitlintCheck, textlintCheck } from "#/features/check-text/index.ts";
import { ADOPTED_TOOLS, withLeftoverConfigs } from "#/features/find-leftover-configs/index.ts";
import { toolsLinkedCheck } from "#/features/install-tools/index.ts";
import { fallowCheck } from "#/features/run-fallow/index.ts";
import { h56mCheck } from "#/features/scan-secrets/index.ts";

export const CHECKS: readonly NamedCheck[] = [
  { name: "h56m", run: h56mCheck },
  { name: "commitlint", run: withLeftoverConfigs(ADOPTED_TOOLS.commitlint, commitlintCheck) },
  { name: "dependencies", run: dependenciesCheck },
  { name: "textlint", run: withLeftoverConfigs(ADOPTED_TOOLS.textlint, textlintCheck) },
  { name: "fallow", run: withLeftoverConfigs(ADOPTED_TOOLS.fallow, fallowCheck) },
  { name: "tools", run: toolsLinkedCheck },
];
