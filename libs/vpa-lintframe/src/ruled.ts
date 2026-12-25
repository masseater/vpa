import { checksFailed } from "@r_masseater/vpa";
import type { installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { ruleOf } from "./active.ts";
import type { Plugins } from "./active.ts";
import { overrideEntries, ruleEntries } from "./entries.ts";
import type { Layer } from "./layers.ts";
import { placeText } from "./misfit.ts";
import type { NativeRule } from "./native-rule.ts";
import { optionsRead } from "./options.ts";
import type { OptionsOf } from "./options.ts";
import { pluginsOf } from "./plugins.ts";
import type { RuleMeta } from "./settings.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @internal */
export interface Ruled<Rule> {
  readonly plugins: Plugins<Rule | NativeRule>;
  readonly optionsOf: OptionsOf;
}

const refuseUnknown = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
  plugins: Plugins<unknown>,
): Effect.Effect<void, ToolError> => {
  const ruleIn = ruleOf(plugins);
  return pipe(
    [...ruleEntries(layers), ...overrideEntries(layers)],
    Arr.filter(({ id }) => Option.isNone(ruleIn(id))),
    Arr.map(({ at }) => placeText(at)),
    Arr.match({
      onEmpty: () => Effect.void,
      onNonEmpty: (unknown) =>
        Effect.fail(checksFailed("rules の id が plugins のどのルールにも無い", unknown)),
    }),
  );
};

/** @internal */
export const ruledBy = <Rule extends RuleMeta, Own>(
  layers: readonly Layer<Rule, Own>[],
): Effect.Effect<Ruled<Rule>, ToolError, ToolServices> =>
  Effect.gen(function* ruled() {
    const plugins = yield* pluginsOf(layers);
    yield* refuseUnknown(layers, plugins);
    const optionsOf = yield* optionsRead(layers, ruleOf(plugins));
    return { plugins, optionsOf };
  });
