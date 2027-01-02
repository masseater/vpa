import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import type { Effect } from "effect";

/** @internal */
export type ToolError = Effect.Error<typeof installAll>;

/** @internal */
export type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @internal */
export type Outcome = ReturnType<typeof mergeOutcomes>;

/** @internal */
export type Finding = Outcome["findings"][number];
