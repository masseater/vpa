import { Array as Arr, Config, Effect, Option, Schema, String as Str } from "effect";

import { ToolsSectionSchema } from "#/config/index.ts";
import type { ToolsSection } from "#/config/index.ts";
import { checksFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

/**
 * Values of VPA_TOOLS, compared case-insensitively, that turn tool installation off.
 * @hime5 vite-plus-adopt.section.disabled-values
 */
const DISABLED = ["false", "0", "off"];

/**
 * Validates the "tools" entry of vite.config and rejects unknown keys, reporting failures as a
 * failed check.
 * @internal
 */
export const decodeSection = (raw: unknown): Effect.Effect<ToolsSection, VpToolsError> =>
  Schema.decodeUnknownEffect(ToolsSectionSchema)(raw, { onExcessProperty: "error" }).pipe(
    Effect.mapError((failure) => checksFailed(`vite.config "tools": ${failure.message}`)),
  );

/**
 * Whether tool installation runs, false only when the VPA_TOOLS environment variable holds an off
 * value.
 * @internal
 * @hime5 vite-plus-adopt.section.tools-enabled
 */
export const toolsEnabled: Effect.Effect<boolean> = Config.option(Config.String("VPA_TOOLS")).pipe(
  Effect.map(Option.exists((value) => Arr.contains(DISABLED, Str.toLowerCase(value)))),
  Effect.map((disabled) => !disabled),
  Effect.orElseSucceed(() => true),
);
