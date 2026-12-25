import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import { lintCommitMessages } from "./commitlint.ts";
import { listCommits } from "./git-commits.ts";
import { readMessageFile } from "./message-file.ts";
import { resolveRange } from "./range.ts";
import type { Settings } from "./settings.ts";

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type Outcome = ReturnType<typeof mergeOutcomes>;

/** @internal */
export const lintRange = ({
  root,
  settings,
}: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* range() {
    const revisions = yield* resolveRange(root);
    const commits = yield* listCommits(root, revisions);
    return yield* lintCommitMessages(settings, root, commits);
  });

/** @internal */
export const lintFile = (context: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* file() {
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
