import { Array as Arr, Effect, Option, pipe } from "effect";

import type { NativeRule } from "#/addon/index.ts";
import { digesting } from "#/check-files/remember/watch-files/index.ts";
import { lintIn } from "#/lint-file/index.ts";
import type { ListedCheck } from "#/lint-file/index.ts";
import type { Planned } from "#/select-targets/index.ts";
import type { Finding, ToolError, ToolServices } from "#/tool-types.ts";

import { checkLeft } from "./check-left.ts";
import { knownBefore } from "./known.ts";
import { recordingModules } from "./loaded-modules.ts";

/** @internal */
export const checkEachFile = <Rule, Own>(
  check: ListedCheck<Rule, Own>,
  planned: readonly Planned<Rule | NativeRule>[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => {
  const active = pipe(
    planned,
    Arr.filter(({ rules }) => Arr.isReadonlyArrayNonEmpty(rules)),
  );
  const lintAll = Effect.map(lintIn(check)(active), ({ findings }) => findings);
  const lintLeft = checkLeft(check, active);
  return knownBefore(check).pipe(
    Effect.flatMap(Option.match({ onNone: () => lintAll, onSome: lintLeft })),
    recordingModules,
    digesting,
  );
};
