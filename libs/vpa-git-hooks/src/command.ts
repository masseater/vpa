import type { installAll, defineTool } from "@r_masseater/vpa";
import type { Effect, Stdio } from "effect";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/**
 * @hime5 vpa-git-hooks.command.command-error
 * @internal
 */
export type CommandError = ToolError;

/**
 * @hime5 vpa-git-hooks.command.command-services
 * @internal
 */
export type CommandServices = ToolServices | Stdio.Stdio;

/**
 * @hime5 vpa-git-hooks.command.command-effect
 * @internal
 */
export type CommandEffect = Effect.Effect<void, CommandError, CommandServices>;
