import { Effect } from "effect";

import { withSection } from "#/entities/check/index.ts";
import { reportOf } from "#/shared/lib/report.ts";
import { listDependencies } from "#/shared/lib/workspace.ts";

import { checkDependencies } from "./dependency-rules.ts";

/** @internal */
export const dependenciesCheck = withSection("dependencyRules", (rules, { root }) =>
  listDependencies(root).pipe(
    Effect.map((dependencies) => reportOf(checkDependencies(rules, dependencies))),
  ),
);
