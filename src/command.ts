import type { Effect, FileSystem, Path, PlatformError, Schema, Stdio } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { VpToolsError } from "./errors.ts";

/**
 * Every failure an adoption command can end with: a vp tool failure, a platform I/O failure or a
 * decoding failure.
 * @internal
 */
export type CommandError = VpToolsError | PlatformError.PlatformError | Schema.SchemaError;

/**
 * Services an adoption command runs against: spawning processes, the file system, path handling and
 * standard streams.
 * @internal
 */
export type CommandServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Stdio.Stdio;

/**
 * An adoption command as a program that produces nothing and fails only with the known command
 * failures.
 * @internal
 */
export type CommandEffect = Effect.Effect<void, CommandError, CommandServices>;
