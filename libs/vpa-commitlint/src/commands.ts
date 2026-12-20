import { checksFailed } from "@r_masseater/vpa";
import type { ToolCommand, ToolContext, ToolError, ToolServices, Outcome } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem } from "effect";

import { lintCommitMessages } from "./commitlint.ts";
import { listCommitMessages } from "./git-commits.ts";
import { resolveRange } from "./range.ts";
import type { Settings } from "./settings.ts";

const firstArgument = (
  context: ToolContext<Settings>,
  usage: string,
): Effect.Effect<string, ToolError> =>
  Effect.fromOption(Arr.head(context.arguments)).pipe(
    Effect.mapError(() => checksFailed(`vpa-commitlint: ${usage}`)),
  );

/** @internal */
export const commitlintCheck = (
  context: ToolContext<Settings>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* range() {
    const revisions = yield* resolveRange(context.root);
    const messages = yield* listCommitMessages(context.root, revisions);
    return yield* lintCommitMessages(context.settings, context.root, messages);
  });

const lintFile = (
  context: ToolContext<Settings>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* file() {
    const messageFile = yield* firstArgument(context, "コミットメッセージのファイルを渡す");
    const fs = yield* FileSystem.FileSystem;
    const message = yield* fs.readFileString(messageFile);
    return yield* lintCommitMessages(context.settings, context.root, [
      { source: messageFile, message },
    ]);
  });

const lintText = (
  context: ToolContext<Settings>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* text() {
    const message = yield* firstArgument(context, "メッセージを渡す");
    return yield* lintCommitMessages(context.settings, context.root, [
      { source: "message", message },
    ]);
  });

/** @internal */
export const COMMANDS: Readonly<Record<string, ToolCommand<Settings>>> = {
  file: { description: "Lints the commit message in a file (commit-msg)", run: lintFile },
  message: { description: "Lints a message given as an argument", run: lintText },
};
