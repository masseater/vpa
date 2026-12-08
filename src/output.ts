import { Effect, Stdio, Stream, Function as Fn } from "effect";

import { checksFailed } from "./errors.ts";
import type { VpToolsError } from "./errors.ts";
import { formatFindings } from "./report.ts";
import type { Report } from "./report.ts";

/**
 * Argument count at which the output writer is called with the stream first rather than curried.
 * @hime5 vite-plus-adopt.output.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Standard stream that command output goes to.
 * @internal
 */
export type Sink = "stdout" | "stderr";

/**
 * Writes text to standard output or standard error, usable both data-first and in a pipe.
 * @internal
 */
export const writeTo: {
  (text: string): (sink: Sink) => Effect.Effect<void, never, Stdio.Stdio>;
  (sink: Sink, text: string): Effect.Effect<void, never, Stdio.Stdio>;
} = Fn.dual(DATA_FIRST_ARITY, (sink: Sink, text: string): Effect.Effect<void, never, Stdio.Stdio> =>
  Effect.gen(function* write() {
    const stdio = yield* Stdio.Stdio;
    yield* Stream.make(text).pipe(Stream.run(stdio[sink]()), Effect.orDie);
  }),
);

/**
 * Ends a check run: fails with the formatted findings when the report is invalid, otherwise prints
 * any findings.
 * @internal
 */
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
