import type { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Config, Effect, Option, String as Str } from "effect";

import type { Settings } from "#/settings.ts";

import { planTools } from "./plan.ts";
import type { Planned } from "./plan.ts";

/** @hime5 vpa-dependencies.planned-tools.disabled-values */
const DISABLED = ["false", "0", "off"];

/** @hime5 vpa-dependencies.planned-tools.tools-enabled */
const toolsEnabled: Effect.Effect<boolean> = Config.option(Config.String("VPA_TOOLS")).pipe(
  Effect.map(Option.exists((value) => Arr.contains(DISABLED, Str.toLowerCase(value)))),
  Effect.map((disabled) => !disabled),
  Effect.orElseSucceed(() => true),
);

/** @internal */
export const plannedTools: (
  settings: Settings,
) => Effect.Effect<Option.Option<readonly Planned[]>, ReturnType<typeof checksFailed>> = Effect.fn(
  function* plannedTools(
    settings: Settings,
  ): Effect.fn.Return<Option.Option<readonly Planned[]>, ReturnType<typeof checksFailed>> {
    const enabled = yield* toolsEnabled;
    if (!enabled) {
      return Option.none();
    }
    const planned = yield* planTools(settings, `${process.platform}-${process.arch}`);
    return Option.some(planned);
  },
);
