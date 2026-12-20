import { Boolean as Bool, Effect } from "effect";
import type { Option } from "effect";

/** @hime5 vpa-lintframe.addon.trace.sampled */
const SAMPLED = "01";

/** @hime5 vpa-lintframe.addon.trace.not-sampled */
const NOT_SAMPLED = "00";

const flagsOf = (sampled: boolean): string =>
  Bool.match(sampled, { onFalse: () => NOT_SAMPLED, onTrue: () => SAMPLED });

/** @hime5 vpa-lintframe.addon.trace.traceparent */
export const traceparent: Effect.Effect<Option.Option<string>> = Effect.currentSpan.pipe(
  Effect.map((span) => `00-${span.traceId}-${span.spanId}-${flagsOf(span.sampled)}`),
  Effect.option,
);
