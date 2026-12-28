import {
  Array as Arr,
  Clock,
  Context,
  Effect,
  Exit,
  Option,
  Record as Rec,
  Schema,
  Tracer,
  pipe,
} from "effect";
import { OtlpExporter } from "effect/observability";

import { exposes } from "./guard.ts";

/** @hime5 vpa-lintframe.addon.trace.recorded-span */
const RecordedSpanSchema = Schema.Struct({
  id: Schema.Finite,
  parent: Schema.NullOr(Schema.Finite),
  name: Schema.String,
  start: Schema.Finite,
  end: Schema.Finite,
  attributes: Schema.Record(Schema.String, Schema.Unknown),
});

type RecordedSpan = typeof RecordedSpanSchema.Type;

const spansIn = RecordedSpanSchema.pipe(
  Schema.Array,
  Schema.fromJsonString,
  Schema.decodeUnknownEffect,
);

/** @hime5 vpa-lintframe.addon.trace.traced */
export interface Traced {
  readonly startSpans: () => void;
  readonly takeSpans: () => string;
}

/** @hime5 vpa-lintframe.addon.trace.is-traced */
const isTraced = exposes<Traced>(["startSpans", "takeSpans"]);

/** @hime5 vpa-lintframe.addon.trace.spans-between-flushes */
const SPANS_BETWEEN_FLUSHES = 1000;

/** @hime5 vpa-lintframe.addon.trace.recording */
interface Recording {
  readonly tracer: Tracer.Tracer;
  readonly under: Tracer.AnySpan;
  readonly startedAt: bigint;
}

const recordIn = ({
  tracer,
  under,
  startedAt,
}: Recording): ((recorded: readonly RecordedSpan[]) => void) => {
  const spans = new Map<number, Tracer.Span>();
  return (recorded) => {
    for (const { id, parent, name, start, end, attributes } of recorded) {
      const span = tracer.span({
        name,
        parent: pipe(
          Option.fromNullOr(parent),
          Option.flatMapNullishOr((of) => spans.get(of)),
          Option.orElseSome(() => under),
        ),
        annotations: Context.empty(),
        links: [],
        startTime: startedAt + BigInt(start),
        kind: "internal",
        root: false,
        sampled: under.sampled,
      });
      for (const [key, value] of Rec.toEntries(attributes)) {
        span.attribute(key, value);
      }
      span.end(startedAt + BigInt(end), Exit.void);
      spans.set(id, span);
    }
  };
};

/** @hime5 vpa-lintframe.addon.trace.flushed */
const flushed = Effect.serviceOption(OtlpExporter.Flusher).pipe(
  Effect.flatMap(Option.match({ onNone: () => Effect.void, onSome: ({ flush }) => flush })),
);

const recordSpans =
  (recording: Recording) =>
  (recorded: readonly RecordedSpan[]): Effect.Effect<void> => {
    const record = recordIn(recording);
    const recordChunk = (chunk: readonly RecordedSpan[]): Effect.Effect<void> =>
      Effect.suspend(() => {
        record(chunk);
        if (chunk.length < SPANS_BETWEEN_FLUSHES) {
          return Effect.void;
        }
        return flushed;
      });
    return Effect.forEach(Arr.chunksOf(recorded, SPANS_BETWEEN_FLUSHES), recordChunk, {
      concurrency: 1,
      discard: true,
    });
  };

/** @hime5 vpa-lintframe.addon.trace.recorder */
interface Recorder extends Omit<Recording, "startedAt"> {
  readonly traced: Traced;
}

const recorderOf = (addon: object): Effect.Effect<Option.Option<Recorder>> =>
  Effect.gen(function* current() {
    const traced = yield* Effect.fromOption(Option.liftPredicate(addon, isTraced));
    const tracer = yield* Effect.tracer;
    const under = yield* Effect.currentParentSpan;
    return { traced, tracer, under };
  }).pipe(
    Effect.option,
    Effect.map(
      Option.filter(({ tracer, under }) => tracer !== Tracer.nativeTracer && under.sampled),
    ),
  );

export const withSpans =
  (addon: object) =>
  <Result, Failure>(called: Effect.Effect<Result, Failure>): Effect.Effect<Result, Failure> =>
    recorderOf(addon).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => called,
          onSome: ({ traced, tracer, under }) =>
            Effect.gen(function* recorded() {
              const startedAt = yield* Clock.currentTimeNanos;
              yield* Effect.sync(() => {
                traced.startSpans();
              });
              const result = yield* Effect.exit(called);
              yield* Effect.suspend(() => spansIn(traced.takeSpans())).pipe(
                Effect.flatMap(recordSpans({ tracer, under, startedAt })),
                Effect.ignoreCause({ log: "Warn" }),
              );
              return yield* result;
            }),
        }),
      ),
    );
