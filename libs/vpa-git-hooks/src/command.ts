import type { ToolError, ToolServices } from "@r_masseater/vpa";
import type { Effect, Stdio } from "effect";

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
