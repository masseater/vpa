import type { reportFindings } from "@r_masseater/node-repo/findings";
import type { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import type { PlatformError } from "effect";

const taggedError = Schema.TaggedError;

export class VpaError extends taggedError<VpaError, { readonly brand: unique symbol }>()(
  "VpaError",
  {
    kind: Schema.Literals(["config-missing", "tool-failed", "checks-failed"]),
    message: Schema.String,
  },
) {}

type CommandFailed = Effect.Error<ReturnType<typeof run>>;

type FindingsReported = Effect.Error<ReturnType<typeof reportFindings>>;

/**
 * @hime5 vpa.errors.tool-error
 * @stability experimental
 */
export type ToolError = CommandFailed | PlatformError.PlatformError | Schema.SchemaError | VpaError;

/**
 * @hime5 vpa.errors.command-error
 * @stability experimental
 */
export type CommandError = FindingsReported | ToolError;

export const configMissing = (message: string): VpaError =>
  VpaError.make({ kind: "config-missing", message });

export const checksFailed = (message: string): VpaError =>
  VpaError.make({ kind: "checks-failed", message });

/** @internal */
export const failWithAll = (messages: readonly string[]): Effect.Effect<void, VpaError> =>
  Arr.match(messages, {
    onEmpty: () => Effect.void,
    onNonEmpty: (all) => pipe(all, Arr.join("\n"), checksFailed, Effect.fail),
  });

export const toolFailed =
  (tool: string) =>
  (cause: unknown): VpaError =>
    VpaError.make({ kind: "tool-failed", message: `${tool} failed: ${String(cause)}` });
