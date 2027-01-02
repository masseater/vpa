import { loadConfig, toolFailed } from "@r_masseater/vpa";
import { Effect, Option, Path, Record as Rec, Schema, pipe } from "effect";

import { capabilitiesIn, isForFallow } from "./fallow-capabilities.ts";
import type { Capabilities } from "./fallow-capabilities.ts";
import { exitCodeOf, launchIn } from "./fallow-launch.ts";
import { SettingsSchema } from "./settings.ts";
import type { ToolError, ToolServices } from "./tool-types.ts";

/** @hime5 vpa-fallow.fallow-command.key */
const KEY = "fallow";

const settingsIn = Effect.fn(function* settingsIn(root: string) {
  const { values } = yield* loadConfig(root, KEY);
  const given = pipe(
    Rec.get(values, KEY),
    Option.getOrElse((): unknown => ({})),
  );
  return yield* Schema.decodeUnknownEffect(SettingsSchema)(given).pipe(
    Effect.mapError(toolFailed("vpa-fallow")),
  );
});

const exitCodeIn = Effect.fn(function* exitCodeIn(
  root: string,
  given: readonly string[],
  capabilities: Capabilities,
): Effect.fn.Return<Option.Option<number>, ToolError, ToolServices> {
  const settings = yield* settingsIn(root);
  const launch = yield* launchIn(root, settings);
  return yield* pipe(
    launch,
    Option.map((place) => exitCodeOf(place, capabilities, given)),
    Effect.transposeOption,
  );
});

/** @internal */
export const runFallow: (
  given: readonly string[],
) => Effect.Effect<Option.Option<number>, ToolError, ToolServices> = Effect.fn(function* runFallow(
  given: readonly string[],
): Effect.fn.Return<Option.Option<number>, ToolError, ToolServices> {
  const path = yield* Path.Path;
  const root = path.resolve(".");
  const installed = yield* capabilitiesIn(root);
  return yield* pipe(
    installed,
    Option.filter((capabilities) => isForFallow(capabilities)(given)),
    Option.match({
      onNone: () => Effect.succeedNone,
      onSome: (capabilities) => exitCodeIn(root, given, capabilities),
    }),
  );
});
