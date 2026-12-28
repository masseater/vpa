import { toolFailed } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Schema, pipe } from "effect";

import { FixSchema } from "#/fix-schema.ts";

import type { NativeRule } from "./native.ts";
import { withSpans } from "./trace.ts";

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

/** @hime5 vpa-lintframe.addon.native-check.answers */
const AnswersSchema = ReportedFindingSchema.pipe(Schema.Array, Schema.Array, Schema.fromJsonString);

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

/**
 * @hime5 vpa-lintframe.addon.native-check.native-check
 * @stability experimental
 */
export interface NativeCheck {
  readonly id: string;
  readonly rule: NativeRule;
  readonly options: Readonly<Record<string, unknown>>;
}

const written = Schema.encodeUnknownEffect(JsonSchema);

const sameAddon = (one: NativeCheck, other: NativeCheck): boolean =>
  one.rule.native.addon === other.rule.native.addon;

const findingOf =
  (id: string) =>
  (found: typeof ReportedFindingSchema.Type): Finding => ({
    rule: id,
    file: found.file,
    line: found.line,
    column: found.column,
    length: found.length,
    message: found.message,
    fix: found.fix,
  });

const checkIn =
  (input: Uint8Array) =>
  (
    checks: Arr.NonEmptyReadonlyArray<NativeCheck>,
  ): Effect.Effect<readonly Finding[], ToolError> => {
    const { addon, file } = Arr.headNonEmpty(checks).rule.native;
    const calls = pipe(
      checks,
      Arr.map(({ rule, options }) => ({ name: rule.native.name, options })),
    );
    return written(calls).pipe(
      Effect.flatMap((rules) =>
        Effect.try({ try: () => addon.check(input, rules), catch: String }).pipe(withSpans(addon)),
      ),
      Effect.flatMap(Schema.decodeEffect(AnswersSchema)),
      Effect.mapBoth({
        onFailure: toolFailed(file),
        onSuccess: (answers) =>
          pipe(
            Arr.zip(checks, answers),
            Arr.flatMap(([{ id }, found]) => pipe(found, Arr.map(findingOf(id)))),
          ),
      }),
      Effect.withSpan("vpa-lintframe.check_rules", {
        attributes: { "vpa-lintframe.addon": file, "vpa-lintframe.rules": checks.length },
      }),
    );
  };

/** @stability experimental */
export const checkNative =
  <Read>(input: NativeInput<Read>) =>
  (checks: readonly NativeCheck[]): Effect.Effect<readonly Finding[], ToolError> =>
    Arr.match(checks, {
      onEmpty: () => Effect.succeed<readonly Finding[]>([]),
      onNonEmpty: (all) =>
        written(input).pipe(
          Effect.mapBoth({
            onFailure: toolFailed("vpa-lintframe"),
            onSuccess: (text) => new TextEncoder().encode(text),
          }),
          Effect.flatMap((encoded) =>
            Effect.forEach(Arr.groupWith(all, sameAddon), checkIn(encoded), { concurrency: 1 }),
          ),
          Effect.map(Arr.flatten),
        ),
    });
