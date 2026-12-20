import { Effect } from "effect";

import { toolFailed } from "./errors.ts";
import type { VpaError } from "./errors.ts";

export const attempt =
  (tool: string) =>
  <Value>(run: () => PromiseLike<Value>): Effect.Effect<Value, VpaError> =>
    Effect.tryPromise({ try: run, catch: toolFailed(tool) });
