import { Effect } from "effect";

import { withSection } from "#/check/index.ts";
import { reportOf } from "#/report.ts";
import { listDependencies } from "#/workspace.ts";

import { checkDependencies } from "./dependency-rules.ts";

/** @internal */
export const dependenciesCheck = withSection("dependencyRules", (rules, { root }) =>
  listDependencies(root).pipe(
    Effect.map((dependencies) => reportOf(checkDependencies(rules, dependencies))),
  ),
);
