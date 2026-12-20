import { Schema } from "effect";

const taggedError = Schema.TaggedError;

export class VpaError extends taggedError<VpaError, { readonly brand: unique symbol }>()(
  "VpaError",
  {
    kind: Schema.Literals(["config-missing", "tool-failed", "checks-failed"]),
    message: Schema.String,
  },
) {}

export const configMissing = (message: string): VpaError =>
  VpaError.make({ kind: "config-missing", message });

export const checksFailed = (message: string): VpaError =>
  VpaError.make({ kind: "checks-failed", message });

export const toolFailed =
  (tool: string) =>
  (cause: unknown): VpaError =>
    VpaError.make({ kind: "tool-failed", message: `${tool} failed: ${String(cause)}` });
