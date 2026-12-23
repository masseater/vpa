import { toolFailed } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Schema, pipe } from "effect";

import { FixSchema } from "#/fix-schema.ts";

import type { NativeRule } from "./native.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.addon.native-check.position */
const PositionSchema = Schema.optionalKey(Schema.Finite);

/** @hime5 vpa-lintframe.addon.native-check.reported-finding */
const ReportedFindingSchema = Schema.Struct({
  file: Schema.String,
  line: PositionSchema,
  column: PositionSchema,
  length: PositionSchema,
  message: Schema.String,
  fix: Schema.optionalKey(FixSchema),
});

/** @hime5 vpa-lintframe.addon.native-check.reported */
const ReportedSchema = ReportedFindingSchema.pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 vpa-lintframe.addon.native-check.json */
const JsonSchema = Schema.fromJsonString(Schema.Unknown);

/** @hime5 vpa-lintframe.addon.native-check.native-file */
export interface NativeFile {
  readonly path: string;
  readonly text: string;
}

/** @stability experimental */
export interface NativeInput<Read> {
  readonly root: string;
  readonly files: readonly NativeFile[];
  readonly read: Read;
}

/** @stability experimental */
export const encodeInput = <Read>(input: NativeInput<Read>): Effect.Effect<Uint8Array, ToolError> =>
  Schema.encodeUnknownEffect(JsonSchema)(input).pipe(
    Effect.mapBoth({
      onFailure: toolFailed("vpa-lintframe"),
      onSuccess: (text) => new TextEncoder().encode(text),
    }),
  );

/**
 * @hime5 vpa-lintframe.addon.native-check.native-check
 * @stability experimental
 */
export interface NativeCheck {
  readonly id: string;
  readonly rule: NativeRule;
  readonly options: Readonly<Record<string, unknown>>;
}

/** @stability experimental */
export const checkNative =
  (input: Uint8Array) =>
  ({ id, rule, options }: NativeCheck): Effect.Effect<readonly Finding[], ToolError> =>
    Schema.encodeUnknownEffect(JsonSchema)(options).pipe(
      Effect.flatMap((written) =>
        Effect.try({
          try: () => rule.native.addon.check(rule.native.name, input, written),
          catch: toolFailed(id),
        }),
      ),
      Effect.flatMap(Schema.decodeEffect(ReportedSchema)),
      Effect.mapBoth({
        onFailure: toolFailed(id),
        onSuccess: (reported) =>
          pipe(
            reported,
            Arr.map((found): Finding => ({
              rule: id,
              file: found.file,
              line: found.line,
              column: found.column,
              length: found.length,
              message: found.message,
              fix: found.fix,
            })),
          ),
      }),
    );
