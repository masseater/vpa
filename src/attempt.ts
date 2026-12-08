import { Effect } from "effect";

import { toolFailed } from "./errors.ts";
import type { VpToolsError } from "./errors.ts";

/**
 * Runs a promise from an external tool as an Effect, turning a rejection into a failure naming the
 * tool.
 */
export const attempt =
  (tool: string) =>
  <Value>(run: () => PromiseLike<Value>): Effect.Effect<Value, VpToolsError> =>
    Effect.tryPromise({ try: run, catch: toolFailed(tool) });
