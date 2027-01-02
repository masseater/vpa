import { Effect, Schema } from "effect";

import { launched, unreadable } from "#/fallow-launch.ts";
import type { placeFor } from "#/fallow-launch.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

/** @internal */
export const listed: <List>(
  place: Effect.Success<ReturnType<typeof placeFor>>,
  args: readonly string[],
  schema: Schema.ConstraintDecoder<List>,
) => Effect.Effect<List, ToolError, ToolServices> = Effect.fn(function* listed<List>(
  place: Effect.Success<ReturnType<typeof placeFor>>,
  args: readonly string[],
  schema: Schema.ConstraintDecoder<List>,
): Effect.fn.Return<List, ToolError, ToolServices> {
  const shape = ["--quiet", "--format", "json", "--config", place.configFile];
  const { code, printed } = yield* launched(place, [...args, ...shape]);
  return yield* Schema.decodeEffect(Schema.fromJsonString(schema))(printed).pipe(
    Effect.mapError(() => unreadable({ args, code, said: printed })),
  );
});
