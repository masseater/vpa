import type { installAll, defineTool } from "@r_masseater/vpa";
import type { Effect, Stdio } from "effect";

/** @internal */
export type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/**
 * @hime5 vpa-git-hooks.git-effect.git-services
 * @internal
 */
export type GitServices = ToolServices | Stdio.Stdio;
