import type { Effect, FileSystem, Path, PlatformError, Schema, Stdio } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { VpToolsError } from "./errors.ts";

/**
 * @hime5 vite-plus-adopt.command.command-error
 * @internal
 */
export type CommandError = VpToolsError | PlatformError.PlatformError | Schema.SchemaError;

/**
 * @hime5 vite-plus-adopt.command.command-services
 * @internal
 */
export type CommandServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Stdio.Stdio;

/**
 * @hime5 vite-plus-adopt.command.command-effect
 * @internal
 */
export type CommandEffect = Effect.Effect<void, CommandError, CommandServices>;
