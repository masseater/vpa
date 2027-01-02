import type { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import { lintCommitMessages } from "./commitlint.ts";
import { listCommits, readMessageFile, resolveRange } from "./read-commits/index.ts";
import type { Settings } from "./settings.ts";
import type { Outcome, ToolError, ToolServices } from "./tool-types.ts";

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

/** @internal */
export const lintRange: (request: ToolContext) => Effect.Effect<Outcome, ToolError, ToolServices> =
  Effect.fn(function* lintRange({
    root,
    settings,
  }: ToolContext): Effect.fn.Return<Outcome, ToolError, ToolServices> {
    const revisions = yield* resolveRange(root);
    const commits = yield* listCommits(root, revisions);
    return yield* lintCommitMessages(settings, root, commits);
  });

/** @internal */
export const lintFile: (context: ToolContext) => Effect.Effect<Outcome, ToolError, ToolServices> =
  Effect.fn(function* lintFile(
    context: ToolContext,
  ): Effect.fn.Return<Outcome, ToolError, ToolServices> {
    const messages = yield* Effect.forEach(
      context.arguments,
      (source) =>
        Effect.map(readMessageFile(context.root, source), (message) => ({ source, message })),
      { concurrency: 1 },
    );
    return yield* lintCommitMessages(context.settings, context.root, messages);
  });

/** @internal */
export const lintText = (context: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> => {
  const messages = pipe(
    context.arguments,
    Arr.map((message) => ({ source: "message", message })),
  );
  return lintCommitMessages(context.settings, context.root, messages);
};
