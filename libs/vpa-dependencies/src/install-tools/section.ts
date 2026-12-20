import { Array as Arr, Config, Effect, Option, String as Str } from "effect";

/** @hime5 vpa-dependencies.section.disabled-values */
const DISABLED = ["false", "0", "off"];

/**
 * @hime5 vpa-dependencies.section.tools-enabled
 * @internal
 */
export const toolsEnabled: Effect.Effect<boolean> = Config.option(Config.String("VPA_TOOLS")).pipe(
  Effect.map(Option.exists((value) => Arr.contains(DISABLED, Str.toLowerCase(value)))),
  Effect.map((disabled) => !disabled),
  Effect.orElseSucceed(() => true),
);
