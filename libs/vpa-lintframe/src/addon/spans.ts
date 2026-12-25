import {
  Array as Arr,
  Clock,
  Context,
  Effect,
  Exit,
  Option,
  Record as Rec,
  Result,
  Schema,
  Tracer,
  pipe,
} from "effect";

import type { FramedAddon } from "./framed.ts";

/** @hime5 vpa-lintframe.addon.spans.attributes */
const AttributesSchema = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]),
);

/** @hime5 vpa-lintframe.addon.spans.recorded-event */
const RecordedEventSchema = Schema.Struct({
  name: Schema.String,
  at: Schema.Finite,
  attributes: AttributesSchema,
});

/** @hime5 vpa-lintframe.addon.spans.recorded-span */
const RecordedSpanSchema = Schema.Struct({
  name: Schema.String,
  parent: Schema.optionalKey(Schema.Finite),
  start: Schema.Finite,
  end: Schema.Finite,
  attributes: AttributesSchema,
  events: Schema.Array(RecordedEventSchema),
});

/** @hime5 vpa-lintframe.addon.spans.recorded */
const RecordedSchema = Schema.Struct({
  spans: Schema.Array(RecordedSpanSchema),
  events: Schema.Array(RecordedEventSchema),
}).pipe(Schema.fromJsonString);

/** @hime5 vpa-lintframe.addon.spans.receiver */
interface Receiver {
  readonly tracer: Tracer.Tracer;
  readonly around: Tracer.Span;
  readonly began: bigint;
}

const tellEvents =
  ({ began }: Receiver) =>
  (span: Tracer.Span, events: readonly (typeof RecordedEventSchema.Type)[]): void => {
    for (const { name, at, attributes } of events) {
      span.event(name, began + BigInt(at), attributes);
    }
  };

const openSpan = (
  { tracer, around, began }: Receiver,
  told: readonly Tracer.Span[],
  { name, parent, start }: typeof RecordedSpanSchema.Type,
): Tracer.Span => {
  const above = pipe(
    Option.fromUndefinedOr(parent),
    Option.flatMap((index) => Arr.get(told, index)),
    Option.getOrElse(() => around),
  );
  return tracer.span({
    name,
    parent: Option.some(above),
    annotations: Context.empty(),
    links: [],
    startTime: began + BigInt(start),
    kind: "internal",
    root: false,
    sampled: above.sampled,
  });
};

const tell =
  (receiver: Receiver) =>
  ({ spans, events }: typeof RecordedSchema.Type): void => {
    const told: Tracer.Span[] = [];
    for (const recorded of spans) {
      const span = openSpan(receiver, told, recorded);
      told.push(span);
      for (const [key, value] of Rec.toEntries(recorded.attributes)) {
        span.attribute(key, value);
      }
      tellEvents(receiver)(span, recorded.events);
      span.end(receiver.began + BigInt(recorded.end), Exit.void);
    }
    tellEvents(receiver)(receiver.around, events);
  };

export interface AddonCalling<Value, Failure> {
  readonly addon: FramedAddon;
  readonly call: () => Value;
  readonly failure: (cause: unknown) => Failure;
}

const recording = <Value, Failure>(
  { addon, call, failure }: AddonCalling<Value, Failure>,
  tracer: Tracer.Tracer,
): Effect.Effect<Value, Failure> =>
  Effect.gen(function* recordedCall() {
    const around = yield* Effect.orDie(Effect.currentSpan);
    const { began, result, taken } = yield* Clock.clockWith((clock) =>
      Effect.sync(() => {
        const now = clock.currentTimeNanosUnsafe();
        addon.recordSpans();
        const answered = Result.try({ try: call, catch: failure });
        return { began: now, result: answered, taken: addon.takeSpans() };
      }),
    );
    const recorded = yield* Effect.orDie(Schema.decodeEffect(RecordedSchema)(taken));
    tell({ tracer, around, began })(recorded);
    return yield* Effect.fromResult(result);
  });

export const calling = <Value, Failure>(
  given: AddonCalling<Value, Failure>,
): Effect.Effect<Value, Failure> =>
  Effect.tracer.pipe(
    Effect.flatMap((tracer) => {
      if (tracer === Tracer.nativeTracer) {
        return Effect.try({ try: given.call, catch: given.failure });
      }
      return recording(given, tracer);
    }),
  );
