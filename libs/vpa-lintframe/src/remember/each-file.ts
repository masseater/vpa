import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { lintIn } from "#/lint-file/index.ts";
import type { ListedCheck } from "#/lint-file/index.ts";
import type { NativeRule } from "#/resolve-rules/index.ts";
import type { Planned } from "#/select-targets/index.ts";
import { digesting } from "#/watch-files/index.ts";

import { checkLeft } from "./check-left.ts";
import { knownBefore } from "./known.ts";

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
