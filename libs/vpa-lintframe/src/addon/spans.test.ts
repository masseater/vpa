import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Clock,
  Context,
  Effect,
  Exit,
  Match,
  Option,
  Record as Rec,
  Result,
  Schema,
  Tracer,
  pipe,
} from "effect";
import { array, constantFrom, nat, record } from "fast-check";

import { calling } from "./spans.ts";

type Calling = Parameters<typeof calling<string, string>>[0];

/** @hime5 vpa-lintframe.test.spans.recorded */
interface Recorded {
  readonly above: number;
  readonly start: number;
  readonly lasts: number;
  readonly value: string | number | boolean;
  readonly events: readonly number[];
}

/** @hime5 vpa-lintframe.test.spans.plan */
interface Plan {
  readonly receiver: string;
  readonly outcome: string;
  readonly spans: readonly Recorded[];
  readonly alone: readonly number[];
}

/** @hime5 vpa-lintframe.test.spans.told */
interface Told {
  readonly name: string;
  readonly under: string;
  readonly from: bigint;
  readonly to: readonly bigint[];
  readonly isSampled: boolean;
  readonly isRoot: boolean;
  readonly kind: string;
  readonly links: number;
  readonly hasContext: boolean;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly events: readonly unknown[];
}

/** @hime5 vpa-lintframe.test.spans.seen */
interface Seen {
  readonly span: Tracer.NativeSpan;
  readonly isRoot: boolean;
}

/** @hime5 vpa-lintframe.test.spans.expected */
interface Expected {
  readonly outcome: string;
  readonly steps: readonly string[];
  readonly told: readonly Told[];
}

/** @hime5 vpa-lintframe.test.spans.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.spans.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.spans.most-spans */
const MOST_SPANS = 5;

/** @hime5 vpa-lintframe.test.spans.most-events */
const MOST_EVENTS = 2;

/** @hime5 vpa-lintframe.test.spans.longest */
const LONGEST = 1_000_000;

/** @hime5 vpa-lintframe.test.spans.one */
const ONE = 1;

/** @hime5 vpa-lintframe.test.spans.began */
const BEGAN = 1_800_000_000_123_456_789n;

/** @hime5 vpa-lintframe.test.spans.nobody */
const NOBODY = "nobody receives spans";

/** @hime5 vpa-lintframe.test.spans.sampled */
const SAMPLED = "a tracer that keeps the span around the call";

/** @hime5 vpa-lintframe.test.spans.unsampled */
const UNSAMPLED = "a tracer that drops the span around the call";

/** @hime5 vpa-lintframe.test.spans.answers */
const ANSWERS = "the addon answers";

/** @hime5 vpa-lintframe.test.spans.throws */
const THROWS = "the addon throws";

/** @hime5 vpa-lintframe.test.spans.nested */
const NESTED = "a span inside a recorded one";

/** @hime5 vpa-lintframe.test.spans.alone */
const ALONE = "an event outside every recorded span";

/** @hime5 vpa-lintframe.test.spans.around */
const AROUND = "around";

/** @hime5 vpa-lintframe.test.spans.event */
const EVENT = "warned";

/** @hime5 vpa-lintframe.test.spans.law */
const LAW = "the tracer is told what Rust recorded, under the span around the call";

/** @hime5 vpa-lintframe.test.spans.outcome-law */
const OUTCOME_LAW = "the caller gets the answer or the failure of the call";

/** @hime5 vpa-lintframe.test.spans.steps-law */
const STEPS_LAW = "a recording surrounds the call, and only when somebody receives it";

/** @hime5 vpa-lintframe.test.spans.outcome */
const OUTCOME = "outcome";

/** @hime5 vpa-lintframe.test.spans.steps */
const STEPS = "steps";

/** @hime5 vpa-lintframe.test.spans.told-checkpoint */
const TOLD = "told";

/** @hime5 vpa-lintframe.test.spans.internal */
const INTERNAL = { isRoot: false, kind: "internal", links: 0, hasContext: true };

/** @hime5 vpa-lintframe.test.spans.json */
const JsonSchema = Schema.fromJsonString(Schema.Unknown);

/** @hime5 vpa-lintframe.test.spans.offsets-arb */
const offsetsArb = array(nat({ max: LONGEST }), { maxLength: MOST_EVENTS });

/** @hime5 vpa-lintframe.test.spans.recorded-arb */
const recordedArb = record({
  above: nat({ max: MOST_SPANS }),
  start: nat({ max: LONGEST }),
  lasts: nat({ max: LONGEST }),
  value: constantFrom<string | number | boolean>("a.md", "", ONE, true),
  events: offsetsArb,
});

/** @hime5 vpa-lintframe.test.spans.plan-arb */
const planArb = record({
  receiver: constantFrom(NOBODY, SAMPLED, UNSAMPLED),
  outcome: constantFrom(ANSWERS, THROWS),
  spans: array(recordedArb, { maxLength: MOST_SPANS }),
  alone: offsetsArb,
});

const nameOf = (index: number): string => `span ${String(index)}`;

const parentOf = ({ above }: Recorded, index: number): Option.Option<number> =>
  Option.liftPredicate(above, (given) => given < index);

const eventAt = (at: number): unknown => ({ name: EVENT, at, attributes: { at } });

const recordedAt = (span: Recorded, index: number): Readonly<Record<string, unknown>> => ({
  name: nameOf(index),
  start: span.start,
  end: span.start + span.lasts,
  attributes: { value: span.value },
  events: pipe(span.events, Arr.map(eventAt)),
  ...Rec.getSomes({ parent: parentOf(span, index) }),
});

const takenOf = ({ spans, alone }: Plan): string =>
  pipe(
    { spans: pipe(spans, Arr.map(recordedAt)), events: pipe(alone, Arr.map(eventAt)) },
    Schema.encodeUnknownOption(JsonSchema),
    Option.getOrThrow,
  );

const after = (offset: number): bigint => BEGAN + BigInt(offset);

const eventTold = (at: number): unknown => [EVENT, after(at), { at }];

const toldOf = (plan: Plan): readonly Told[] => {
  const isSampled = plan.receiver === SAMPLED;
  const around = {
    name: AROUND,
    under: "",
    from: BEGAN,
    to: [BEGAN],
    isSampled,
    ...INTERNAL,
    attributes: {},
    events: pipe(plan.alone, Arr.map(eventTold)),
  };
  const inside = pipe(
    plan.spans,
    Arr.map((span, index) => ({
      name: nameOf(index),
      under: Option.match(parentOf(span, index), { onNone: () => AROUND, onSome: nameOf }),
      from: after(span.start),
      to: [after(span.start + span.lasts)],
      isSampled,
      ...INTERNAL,
      attributes: { value: span.value },
      events: pipe(span.events, Arr.map(eventTold)),
    })),
  );
  return [around, ...inside];
};

const expectedOf = (plan: Plan): Expected => {
  if (plan.receiver === NOBODY) {
    return { outcome: plan.outcome, steps: ["call"], told: [] };
  }
  return { outcome: plan.outcome, steps: ["record", "call", "take"], told: toldOf(plan) };
};

const endsOf = ({ status }: Tracer.NativeSpan): readonly bigint[] =>
  Match.value(status).pipe(
    Match.tag("Ended", ({ endTime }) => [endTime]),
    Match.orElse(() => []),
  );

const nameIn = (parent: Option.Option<Tracer.AnySpan>): string =>
  Option.match(parent, {
    onNone: () => "",
    onSome: (span) =>
      Match.value(span).pipe(
        Match.tag("Span", ({ name }) => name),
        Match.orElse(({ spanId }) => spanId),
      ),
  });

const toldIn = ({ span, isRoot }: Seen): Told => ({
  name: span.name,
  under: nameIn(span.parent),
  from: span.startTime,
  to: endsOf(span),
  isSampled: span.sampled,
  isRoot,
  kind: span.kind,
  links: span.links.length,
  hasContext: Context.isContext(span.annotations),
  attributes: Rec.fromEntries(span.attributes),
  events: span.events,
});

const clockAt = (now: bigint): Clock.Clock => ({
  currentTimeMillisUnsafe: () => Number(now),
  currentTimeMillis: Effect.succeed(Number(now)),
  currentTimeNanosUnsafe: () => now,
  currentTimeNanos: Effect.succeed(now),
  monotonicTimeNanosUnsafe: () => now,
  monotonicTimeNanos: Effect.succeed(now),
  sleep: () => Effect.void,
});

const tracedInto =
  (note: (seen: Seen) => void, { receiver }: Plan) =>
  <Value>(call: Effect.Effect<Value>): Effect.Effect<Value> => {
    if (receiver === NOBODY) {
      return call;
    }
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        note({ span, isRoot: options.root });
        return span;
      },
    });
    return call.pipe(
      Effect.withSpan(AROUND, { sampled: receiver === SAMPLED }),
      Effect.withTracer(tracer),
    );
  };

const callingFor = (plan: Plan, note: (step: string) => void): Calling => ({
  addon: {
    vpaLintframeVersion: () => "",
    recordSpans: (): void => {
      note("record");
    },
    takeSpans: (): string => {
      note("take");
      return takenOf(plan);
    },
  },
  call: (): string => {
    note("call");
    if (plan.outcome === THROWS) {
      throw new Error(THROWS);
    }
    return ANSWERS;
  },
  failure: (cause) =>
    Match.value(cause).pipe(
      Match.when(Match.instanceOf(Error), ({ message }) => message),
      Match.orElse(String),
    ),
});

const reached = ({ receiver, outcome, spans, alone }: Plan): readonly string[] => {
  const isNested = pipe(
    spans,
    Arr.some((span) => pipe(spans.indexOf(span), (index) => Option.isSome(parentOf(span, index)))),
  );
  return pipe(
    [
      [receiver, true],
      [outcome, true],
      [NESTED, isNested],
      [ALONE, Arr.isReadonlyArrayNonEmpty(alone)],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

/** @hime5 vpa-lintframe.test.spans.inner */
const INNER: Recorded = { above: MOST_SPANS, start: ONE, lasts: ONE, value: "a.md", events: [ONE] };

/** @hime5 vpa-lintframe.test.spans.two-spans */
const TWO_SPANS: readonly Recorded[] = [INNER, { ...INNER, above: 0 }];

oracleProperty({
  id: "vpa-lintframe.addon.spans",
  owns: [
    "src/addon/spans.ts#calling",
    "src/addon/spans.ts#recording",
    "src/addon/spans.ts#tell",
    "src/addon/spans.ts#openSpan",
    "src/addon/spans.ts#tellEvents",
  ],
  law: {
    statement:
      "While somebody receives spans, a call into an addon is recorded, and each recorded span reaches the tracer once: under the recorded span that it names as its parent or else under the span around the call, at the time of the call plus its offsets, with its attributes and events, and sampled as the span above it. An event outside every recorded span belongs to the span around the call. While nobody receives spans, nothing is recorded. In every case the caller gets the answer or the failure of the call itself.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, The addon of the linter itself",
    limits: "At most five spans, two events in each, and an addon that answers in this process.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [NOBODY, SAMPLED, UNSAMPLED, ANSWERS, THROWS, NESTED, ALONE],
    constructed: [
      {
        name: NOBODY,
        enters: [NOBODY, ANSWERS],
        build: (generated: Plan): Plan => ({ ...generated, receiver: NOBODY, outcome: ANSWERS }),
      },
      {
        name: UNSAMPLED,
        enters: [UNSAMPLED],
        build: (generated: Plan): Plan => ({
          ...generated,
          receiver: UNSAMPLED,
          spans: TWO_SPANS,
        }),
      },
      {
        name: "a failure with everything recorded",
        enters: [SAMPLED, THROWS, NESTED, ALONE],
        build: (): Plan => ({
          receiver: SAMPLED,
          outcome: THROWS,
          spans: TWO_SPANS,
          alone: [ONE],
        }),
      },
    ],
  },
  reached,
  model: expectedOf,
  driver: (plan, observe) => {
    const steps: string[] = [];
    const seen: Seen[] = [];
    const given = callingFor(plan, (step) => {
      steps.push(step);
    });
    const called = Effect.suspend(() => calling(given)).pipe(
      Effect.result,
      Effect.map(Result.merge),
      tracedInto((told) => {
        seen.push(told);
      }, plan),
      Effect.provideService(Clock.Clock, clockAt(BEGAN)),
    );
    const told = Effect.sync((): unknown => pipe(seen, Arr.map(toldIn))).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
    );
    return Effect.promise(() => Effect.runPromiseExit(called)).pipe(
      Effect.map(Exit.match({ onFailure: String, onSuccess: String })),
      Effect.zip(told),
      Effect.flatMap(([outcome, spans]) =>
        Effect.sync(() => {
          observe(OUTCOME, outcome);
          observe(STEPS, steps);
          observe(TOLD, spans);
        }),
      ),
      Effect.runPromise,
    );
  },
  check: (_plan, observations, expected) => {
    const at = (checkpoint: string): unknown =>
      pipe(
        observations,
        Arr.findFirst((observation) => observation.checkpoint === checkpoint),
        Option.map(({ value }) => value),
        Option.getOrElse(() => "nothing observed"),
      );
    return (
      differs(OUTCOME, OUTCOME_LAW, at(OUTCOME), expected.outcome) ??
      differs(STEPS, STEPS_LAW, at(STEPS), expected.steps) ??
      differs(TOLD, LAW, at(TOLD), expected.told) ??
      pass
    );
  },
  calibrations: [
    {
      name: "hides the failure of the call",
      law: OUTCOME_LAW,
      history: { constructed: "a failure with everything recorded" },
      corrupt: (): readonly Observation[] => [{ checkpoint: OUTCOME, value: ANSWERS }],
    },
    {
      name: "records for nobody",
      law: STEPS_LAW,
      history: { constructed: NOBODY },
      corrupt: (): readonly Observation[] => [
        { checkpoint: OUTCOME, value: ANSWERS },
        { checkpoint: STEPS, value: ["record", "call", "take"] },
      ],
    },
    {
      name: "tells the tracer nothing",
      law: LAW,
      history: { constructed: UNSAMPLED },
      corrupt: (observations): readonly Observation[] =>
        pipe(
          observations,
          Arr.map(({ checkpoint, value }) => {
            if (checkpoint === TOLD) {
              return { checkpoint, value: [] };
            }
            return { checkpoint, value };
          }),
        ),
    },
  ],
});
