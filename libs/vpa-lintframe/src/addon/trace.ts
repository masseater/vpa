import { Clock, Context, Effect, Exit, Option, Record as Rec, Schema, Tracer, pipe } from "effect";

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

const isTraced = exposes<Traced>(["startSpans", "takeSpans"]);

/** @hime5 vpa-lintframe.addon.trace.recording */
interface Recording {
  readonly tracer: Tracer.Tracer;
  readonly under: Tracer.AnySpan;
  readonly startedAt: bigint;
}

/** @hime5 vpa-lintframe.addon.trace.recorder */
interface Recorder extends Omit<Recording, "startedAt"> {
  readonly traced: Traced;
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

const recorderOf = Effect.fnUntraced(
  function* recorderOf(addon: object) {
    const traced = yield* Effect.fromOption(Option.liftPredicate(addon, isTraced));
    const tracer = yield* Effect.tracer;
    const under = yield* Effect.currentParentSpan;
    return { traced, tracer, under };
  },
  Effect.option,
  Effect.map(Option.filter(({ tracer, under }) => tracer !== Tracer.nativeTracer && under.sampled)),
);

const recording = <Result, Failure>(
  called: Effect.Effect<Result, Failure>,
): ((recorder: Recorder) => Effect.Effect<Result, Failure>) =>
  Effect.fnUntraced(function* recordedCall({ traced, tracer, under }: Recorder) {
    const startedAt = yield* Clock.currentTimeNanos;
    yield* Effect.sync(() => {
      traced.startSpans();
    });
    const result = yield* Effect.exit(called);
    yield* Effect.suspend(() => spansIn(traced.takeSpans())).pipe(
      Effect.map(recordIn({ tracer, under, startedAt })),
      Effect.ignoreCause({ log: "Warn" }),
    );
    return yield* result;
  });

export const withSpans =
  (addon: object) =>
  <Result, Failure>(called: Effect.Effect<Result, Failure>): Effect.Effect<Result, Failure> =>
    recorderOf(addon).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => called,
          onSome: (recorder) => recording(called)(recorder),
        }),
      ),
    );
