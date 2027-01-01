import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import type { installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Exit,
  Match,
  Option,
  Predicate,
  Record as Rec,
  Tracer,
  pipe,
} from "effect";

import { exposes } from "./guard.ts";
import { callAddon } from "./load.ts";
import { checkNative } from "./native-check.ts";
import { loadNativePlugin } from "./native.ts";
import type { NativeAddon } from "./native.ts";
import type { Traced } from "./trace.ts";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.test.trace.plugin */
const PLUGIN = new URL("../../test-plugin/Cargo.toml", import.meta.url).href;

/** @hime5 vpa-lintframe.test.trace.timeout */
const TIMEOUT = 600_000;

/** @hime5 vpa-lintframe.test.trace.files */
const FILES = 2;

/** @hime5 vpa-lintframe.test.trace.input */
const INPUT = Buffer.from(
  '{"root":"/","files":[{"path":"a.md","text":"TODO"},{"path":"b.md","text":""}],"read":{}}',
);

/** @hime5 vpa-lintframe.test.trace.checked */
const CHECKED = '[{"name":"no-todo","options":{}}]';

/** @hime5 vpa-lintframe.test.trace.refused */
const REFUSED = "not the rules to run";

/** @hime5 vpa-lintframe.test.trace.traced-addon */
type TracedAddon = NativeAddon & Traced;

/** @hime5 vpa-lintframe.test.trace.is-traced */
const isTraced = exposes<TracedAddon>(["check", "startSpans", "takeSpans"]);

/** @hime5 vpa-lintframe.test.trace.addon */
const tracedAddon = loadNativePlugin(PLUGIN).pipe(
  Effect.flatMap(({ rules }) =>
    pipe(
      Rec.values(rules),
      Arr.head,
      Option.map(({ native }) => native.addon),
      Option.filter(isTraced),
      Effect.fromOption,
    ),
  ),
  Effect.orDie,
);

/** @hime5 vpa-lintframe.test.trace.shown-span */
interface ShownSpan {
  readonly name: string;
  readonly under: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly inside: boolean;
}

/** @hime5 vpa-lintframe.test.trace.traced-run */
interface TracedRun {
  readonly failed: boolean;
  readonly spans: readonly ShownSpan[];
}

const timesOf = ({ status }: Tracer.Span): readonly bigint[] =>
  Match.value(status).pipe(
    Match.tag("Ended", ({ startTime, endTime }) => [startTime, endTime]),
    Match.orElse(() => []),
  );

const isInside =
  (parent: Tracer.Span) =>
  (span: Tracer.Span): boolean => {
    const [starts, ends] = timesOf(parent);
    const [start, end] = timesOf(span);
    return (
      Predicate.isNotUndefined(starts) &&
      Predicate.isNotUndefined(ends) &&
      Predicate.isNotUndefined(start) &&
      Predicate.isNotUndefined(end) &&
      starts <= start &&
      start <= end &&
      end <= ends
    );
  };

const shownIn =
  (spans: readonly Tracer.Span[]) =>
  (span: Tracer.Span): ShownSpan => {
    const parent = pipe(
      span.parent,
      Option.flatMap(({ spanId }) =>
        pipe(
          spans,
          Arr.findFirst((other) => other.spanId === spanId),
        ),
      ),
    );
    return {
      name: span.name,
      under: Option.match(parent, { onNone: () => "", onSome: ({ name }) => name }),
      attributes: Rec.fromEntries(span.attributes),
      inside: Option.match(parent, { onNone: () => true, onSome: (over) => isInside(over)(span) }),
    };
  };

const check = (
  addon: Effect.Effect<TracedAddon>,
  asked: readonly string[],
): Effect.Effect<readonly string[], ToolError> =>
  callAddon({
    addon,
    name: "probe",
    files: FILES,
    call: (loaded) =>
      pipe(
        asked,
        Arr.map((rules) => loaded.check(INPUT, rules)),
      ),
  });

const traced = <Result, Failure>(run: Effect.Effect<Result, Failure>): Effect.Effect<TracedRun> =>
  Effect.gen(function* tracedRun() {
    const spans: Tracer.Span[] = [];
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);
        return span;
      },
    });
    const exit = yield* run.pipe(Effect.withTracer(tracer), Effect.exit);
    return { failed: Exit.isFailure(exit), spans: pipe(spans, Arr.map(shownIn(spans))) };
  });

const spansUnder = (over: ShownSpan): readonly ShownSpan[] => [
  over,
  { name: "no-todo", under: over.name, attributes: { files: FILES }, inside: true },
  { name: "file", under: "no-todo", attributes: { "code.file.path": "a.md" }, inside: true },
  { name: "file", under: "no-todo", attributes: { "code.file.path": "b.md" }, inside: true },
];

layer(fixtureLayer, { excludeTestServices: true, timeout: TIMEOUT })(
  "the spans of an addon",
  (it) => {
    it.effect.each([
      { asked: [CHECKED], failed: false },
      { asked: [CHECKED, REFUSED], failed: true },
    ])(
      "are recorded under the span of the call, failed: $failed",
      ({ asked, failed }) =>
        Effect.gen(function* records() {
          const addon = yield* tracedAddon;
          const run = yield* traced(check(Effect.succeed(addon), asked));
          const over = {
            name: "probe.native",
            under: "",
            attributes: { "probe.files": FILES },
            inside: true,
          };
          deepStrictEqual(run, { failed, spans: spansUnder(over) });
        }),
      TIMEOUT,
    );

    it.effect(
      "are not collected while no tracer keeps them",
      () =>
        Effect.gen(function* collectsNothing() {
          const addon = yield* tracedAddon;
          yield* check(Effect.succeed(addon), [CHECKED]);
          strictEqual(addon.takeSpans(), "[]");
        }),
      TIMEOUT,
    );
  },
);

layer(fixtureLayer, { excludeTestServices: true, timeout: TIMEOUT })(
  "the spans of a rule plugin",
  (it) => {
    it.effect(
      "are recorded under one span for the plugin",
      () =>
        Effect.gen(function* recordsRules() {
          const { rules } = yield* loadNativePlugin(PLUGIN).pipe(Effect.orDie);
          const rule = yield* Effect.fromOption(Rec.get(rules, "no-todo")).pipe(Effect.orDie);
          const files = [
            { path: "a.md", text: "TODO" },
            { path: "b.md", text: "" },
          ];
          const run = yield* traced(
            checkNative({ root: "/", files, read: {} })([{ id: "no-todo", rule, options: {} }]),
          );
          const over = {
            name: "vpa-lintframe.check_rules",
            under: "",
            attributes: { "vpa-lintframe.addon": rule.native.file, "vpa-lintframe.rules": 1 },
            inside: true,
          };
          deepStrictEqual(run, { failed: false, spans: spansUnder(over) });
        }),
      TIMEOUT,
    );
  },
);
