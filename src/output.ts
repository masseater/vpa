import { Effect, Stdio, Stream, Function as Fn } from "effect";

import { checksFailed } from "./errors.ts";
import type { VpToolsError } from "./errors.ts";
import { formatFindings } from "./report.ts";
import type { Report } from "./report.ts";

/** @hime5 vite-plus-adopt.output.data-first-arity Argument count at which the output writer is called with the stream first rather than curried. */
const DATA_FIRST_ARITY = 2;

/** @internal */
export type Sink = "stdout" | "stderr";

/** @internal */
export const writeTo: {
  (text: string): (sink: Sink) => Effect.Effect<void, never, Stdio.Stdio>;
  (sink: Sink, text: string): Effect.Effect<void, never, Stdio.Stdio>;
} = Fn.dual(DATA_FIRST_ARITY, (sink: Sink, text: string): Effect.Effect<void, never, Stdio.Stdio> =>
  Effect.gen(function* write() {
    const stdio = yield* Stdio.Stdio;
    yield* Stream.make(text).pipe(Stream.run(stdio[sink]()), Effect.orDie);
  }),
);

/** @internal */
export const finish = (report: Report): Effect.Effect<void, VpToolsError, Stdio.Stdio> => {
  const text = formatFindings(report.findings);
  if (!report.valid) {
    return Effect.fail(checksFailed(text));
  }
  if (text === "") {
    return Effect.void;
  }
  return writeTo("stdout", `${text}\n`);
};
