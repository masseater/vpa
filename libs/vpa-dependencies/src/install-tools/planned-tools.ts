import type { checksFailed } from "@r_masseater/vpa";
import { Effect, Option } from "effect";

import type { Settings } from "#/settings.ts";

import { planTools } from "./plan.ts";
import type { Planned } from "./plan.ts";
import { toolsEnabled } from "./section.ts";

/** @internal */
export const plannedTools = (
  settings: Settings,
): Effect.Effect<Option.Option<readonly Planned[]>, ReturnType<typeof checksFailed>> =>
  Effect.gen(function* plan() {
    const enabled = yield* toolsEnabled;
    if (!enabled) {
      return Option.none();
    }
    const planned = yield* planTools(settings, `${process.platform}-${process.arch}`);
    return Option.some(planned);
  });
