import { Schema } from "effect";

/** Alias of the Effect tagged error constructor that the error class extends. */
const taggedError = Schema.TaggedError;

export class VpToolsError extends taggedError<VpToolsError, { readonly brand: unique symbol }>()(
  "VpToolsError",
  {
    kind: Schema.Literals(["config-missing", "tool-failed", "checks-failed"]),
    message: Schema.String,
  },
) {}

/** Failure when the repository config lacks something a command needs. */
export const configMissing = (message: string): VpToolsError =>
  VpToolsError.make({ kind: "config-missing", message });

/** Failure when one or more repository checks report problems. */
export const checksFailed = (message: string): VpToolsError =>
  VpToolsError.make({ kind: "checks-failed", message });

/** Failure when an external tool throws or rejects, naming the tool and its cause. */
export const toolFailed =
  (tool: string) =>
  (cause: unknown): VpToolsError =>
    VpToolsError.make({ kind: "tool-failed", message: `${tool} failed: ${String(cause)}` });
