import type { Effect, FileSystem, Option, Path, PlatformError, Schema } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { ToolSections } from "#/config/index.ts";
import type { VpToolsError } from "#/errors.ts";
import type { Report } from "#/report.ts";

/**
 * What a check reads: repository root, its config and the commit range under review.
 * @internal
 */
export interface CheckContext {
  readonly root: string;
  readonly config: ToolSections;
  readonly range: string;
}

/**
 * Failures a repository check may end with.
 * @internal
 */
export type CheckError = VpToolsError | PlatformError.PlatformError | Schema.SchemaError;

/**
 * Platform services a check needs to spawn processes and read files.
 * @internal
 */
export type CheckServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path;

/**
 * One repository check, yielding a report when it has something to say.
 * @internal
 */
export type Check = (
  context: CheckContext,
) => Effect.Effect<Option.Option<Report>, CheckError, CheckServices>;

/**
 * Check paired with the label it is shown under.
 * @internal
 */
export interface NamedCheck {
  readonly name: string;
  readonly run: Check;
}
