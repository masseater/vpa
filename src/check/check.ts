import type { Effect, FileSystem, Option, Path, PlatformError, Schema } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { ToolSections } from "#/config/index.ts";
import type { VpToolsError } from "#/errors.ts";
import type { Report } from "#/report.ts";

/**
 * @hime5 vite-plus-adopt.check.check-context
 * @internal
 */
export interface CheckContext {
  readonly root: string;
  readonly config: ToolSections;
  readonly range: string;
}

/**
 * @hime5 vite-plus-adopt.check.check-error
 * @internal
 */
export type CheckError = VpToolsError | PlatformError.PlatformError | Schema.SchemaError;

/**
 * @hime5 vite-plus-adopt.check.check-services
 * @internal
 */
export type CheckServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path;

/**
 * @hime5 vite-plus-adopt.check.check
 * @internal
 */
export type Check = (
  context: CheckContext,
) => Effect.Effect<Option.Option<Report>, CheckError, CheckServices>;

/**
 * @hime5 vite-plus-adopt.check.named-check
 * @internal
 */
export interface NamedCheck {
  readonly name: string;
  readonly run: Check;
}
