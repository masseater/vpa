import type { Outcome, ToolContext, ToolError, ToolServices } from "@r_masseater/vpa";
import { Effect } from "effect";

import { checkDependencies } from "./dependency-rules.ts";
import { listDependencies } from "./list-dependencies.ts";
import type { Settings } from "./settings.ts";

/** @internal */
export const dependencyRulesCheck = ({
  root,
  settings,
}: ToolContext<Settings>): Effect.Effect<Outcome, ToolError, ToolServices> =>
  listDependencies(root).pipe(
    Effect.map((dependencies) => ({ findings: checkDependencies(settings, dependencies) })),
  );
