import { Array as Arr, Config, Effect, Option, Schema, String as Str } from "effect";

import { ToolsSectionSchema } from "#/config/index.ts";
import type { ToolsSection } from "#/config/index.ts";
import { checksFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

/** @hime5 vite-plus-adopt.section.disabled-values Values of VPA_TOOLS, compared case-insensitively, that turn tool installation off. */
const DISABLED = ["false", "0", "off"];

/** @internal */
export const decodeSection = (raw: unknown): Effect.Effect<ToolsSection, VpToolsError> =>
  Schema.decodeUnknownEffect(ToolsSectionSchema)(raw, { onExcessProperty: "error" }).pipe(
    Effect.mapError((failure) => checksFailed(`vite.config "tools": ${failure.message}`)),
  );

/** @hime5 vite-plus-adopt.section.tools-enabled Whether tool installation runs, false only when the VPA_TOOLS environment variable holds an off value. @internal */
export const toolsEnabled: Effect.Effect<boolean> = Config.option(Config.String("VPA_TOOLS")).pipe(
  Effect.map(Option.exists((value) => Arr.contains(DISABLED, Str.toLowerCase(value)))),
  Effect.map((disabled) => !disabled),
  Effect.orElseSucceed(() => true),
);
