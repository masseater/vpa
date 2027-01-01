import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Schema } from "effect";

import { MISSING, everyName, unknownName } from "#/settings/index.ts";
import type { Misfit } from "#/settings/index.ts";

import type { NativeRule } from "./native.ts";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.addon.native-options.place */
const PlaceSchema = Schema.Array(Schema.Union([Schema.String, Schema.Finite]));

/** @hime5 vpa-lintframe.addon.native-options.told-misfit */
const ToldMisfitSchema = Schema.Union([
  Schema.Struct({ at: PlaceSchema, takes: Schema.Array(Schema.String) }),
  Schema.Struct({ at: PlaceSchema, missing: Schema.String }),
  Schema.Struct({ at: PlaceSchema, reason: Schema.String }),
]);

/** @hime5 vpa-lintframe.addon.native-options.answer */
const AnswerSchema = ToldMisfitSchema.pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 vpa-lintframe.addon.native-options.json */
const JsonSchema = Schema.fromJsonString(Schema.Unknown);

const misfitOf = (told: typeof ToldMisfitSchema.Type): Misfit => {
  if ("takes" in told) {
    return { at: told.at, told: unknownName(told.takes) };
  }
  if ("missing" in told) {
    return { at: told.at, told: MISSING };
  }
  return { at: told.at, told: told.reason };
};

/** @internal */
export const nativeMisfits = (
  { native: { addon, name, file, takes } }: NativeRule,
  options: Readonly<Record<string, unknown>>,
): Effect.Effect<readonly Misfit[], ToolError> => {
  if (Arr.isReadonlyArrayEmpty(takes)) {
    return Effect.succeed(everyName(options));
  }
  return Schema.encodeUnknownEffect(JsonSchema)(options).pipe(
    Effect.flatMap((text) => Effect.try({ try: () => addon.misfits(name, text), catch: String })),
    Effect.flatMap(Schema.decodeEffect(AnswerSchema)),
    Effect.mapBoth({ onFailure: toolFailed(file), onSuccess: Arr.map(misfitOf) }),
  );
};
