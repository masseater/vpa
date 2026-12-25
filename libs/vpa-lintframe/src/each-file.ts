import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { checkLeft } from "./check-left.ts";
import { digesting } from "./digest.ts";
import { lintIn } from "./file-check.ts";
import type { ListedCheck } from "./file-check.ts";
import type { Planned } from "./group.ts";
import { knownBefore } from "./known.ts";
import type { NativeRule } from "./native-rule.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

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
    digesting,
  );
};
