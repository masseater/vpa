import { checksFailed, toolFailed } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { FixSchema } from "#/fix-schema.ts";
import { ruleFailed } from "#/running-rule.ts";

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

/** @hime5 vpa-lintframe.addon.native-check.failed */
const FailedSchema = Schema.Struct({
  call: Schema.optionalKey(Schema.Finite),
  file: Schema.optionalKey(Schema.String),
  reason: Schema.String,
});

/** @hime5 vpa-lintframe.addon.native-check.reads-schema */
const ReadsSchema = Schema.Record(Schema.String, Schema.Array(Schema.String));

/** @hime5 vpa-lintframe.addon.native-check.answer */
const AnswerSchema = Schema.Union([
  Schema.Struct({
    findings: ReportedFindingSchema.pipe(Schema.Array, Schema.Array),
    reads: Schema.optionalKey(ReadsSchema),
  }),
  Schema.Struct({ failed: FailedSchema }),
]).pipe(Schema.fromJsonString);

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

/**
 * @hime5 vpa-lintframe.addon.native-check.found
 * @stability experimental
 */
export interface NativeFound {
  readonly findings: readonly Finding[];
  readonly reads: Readonly<Record<string, readonly string[]>>;
}

/** @hime5 vpa-lintframe.addon.native-check.encoded */
interface Encoded {
  readonly bytes: Uint8Array;
  readonly nothing: NativeFound;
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

const failureOf =
  (checks: Arr.NonEmptyReadonlyArray<NativeCheck>) =>
  ({ call, file, reason }: typeof FailedSchema.Type): ToolError => {
    const ids = pipe(
      checks,
      Arr.map(({ id }) => id),
    );
    const failing = pipe(
      Option.fromUndefinedOr(call),
      Option.flatMap((index) => Arr.get(ids, index)),
      Option.match({
        onNone: () =>
          ruleFailed({ id: Arr.headNonEmpty(checks).rule.native.file, file }, [
            `1 つずつなら失敗しないルール: ${Arr.join(ids, ", ")}`,
          ]),
        onSome: (id) => ruleFailed({ id, file }),
      }),
    );
    return failing(reason);
  };

const readsOtherFiles = ({ rule }: NativeCheck): boolean => rule.meta.readsOtherFiles;

const foundBy =
  (checks: Arr.NonEmptyReadonlyArray<NativeCheck>, nothing: NativeFound) =>
  (answer: typeof AnswerSchema.Type): Effect.Effect<NativeFound, ToolError> => {
    if ("failed" in answer) {
      return Effect.fail(failureOf(checks)(answer.failed));
    }
    const findings = pipe(
      Arr.zip(checks, answer.findings),
      Arr.flatMap(([{ id }, found]) => pipe(found, Arr.map(findingOf(id)))),
    );
    if (pipe(checks, Arr.some(readsOtherFiles))) {
      return Effect.succeed({ findings, reads: answer.reads ?? {} });
    }
    return Effect.succeed({ findings, reads: { ...nothing.reads, ...answer.reads } });
  };

const together = (one: NativeFound, other: NativeFound): NativeFound => ({
  findings: [...one.findings, ...other.findings],
  reads: Rec.intersection(one.reads, other.reads, (left, right) => [...left, ...right]),
});

const checkIn =
  ({ bytes, nothing }: Encoded) =>
  (checks: Arr.NonEmptyReadonlyArray<NativeCheck>): Effect.Effect<NativeFound, ToolError> => {
    const { addon, file } = Arr.headNonEmpty(checks).rule.native;
    const calls = pipe(
      checks,
      Arr.map(({ rule, options }) => ({ name: rule.native.name, options })),
    );
    return written(calls).pipe(
      Effect.flatMap((rules) =>
        Effect.try({ try: () => addon.check(bytes, rules), catch: String }).pipe(withSpans(addon)),
      ),
      Effect.flatMap(Schema.decodeEffect(AnswerSchema)),
      Effect.mapError(toolFailed(file)),
      Effect.flatMap(foundBy(checks, nothing)),
      Effect.withSpan("vpa-lintframe.check_rules", {
        attributes: { "vpa-lintframe.addon": file, "vpa-lintframe.rules": checks.length },
      }),
    );
  };

/** @stability experimental */
export const checkNative =
  <Read>(input: NativeInput<Read>) =>
  (checks: readonly NativeCheck[]): Effect.Effect<NativeFound, ToolError> => {
    const readNothing = pipe(
      input.files,
      Arr.map(({ path }): readonly [string, readonly string[]] => [path, []]),
    );
    const nothing = { findings: [], reads: Rec.fromEntries(readNothing) };
    return Arr.match(checks, {
      onEmpty: () => Effect.succeed(nothing),
      onNonEmpty: (all) =>
        written(input).pipe(
          Effect.mapBoth({
            onFailure: (cause) =>
              checksFailed(`Rust のルールへ渡す入力を JSON にできない: ${String(cause)}`),
            onSuccess: (text) => ({ bytes: new TextEncoder().encode(text), nothing }),
          }),
          Effect.flatMap((encoded) =>
            Effect.forEach(Arr.groupWith(all, sameAddon), checkIn(encoded), { concurrency: 1 }),
          ),
          Effect.map((found) => Arr.reduce(found, nothing, together)),
        ),
    });
  };
