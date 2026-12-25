import { checksFailed } from "@r_masseater/vpa";
import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { lintCommitMessages } from "./commitlint.ts";
import { listCommits } from "./git-commits.ts";
import { readMessageFile } from "./message-file.ts";
import { resolveRange } from "./range.ts";
import type { Settings } from "./settings.ts";

type ToolCommand = NonNullable<
  Parameters<typeof defineTool<string, Settings, unknown>>[0]["commands"]
>[string];

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type Outcome = ReturnType<typeof mergeOutcomes>;

/** @hime5 vpa-commitlint.commands.one */
const ONE = 1;

const onlyArgument = (
  { arguments: given }: ToolContext,
  message: string,
): Effect.Effect<string, ToolError> =>
  pipe(
    Arr.head(given),
    Option.filter(() => given.length === ONE),
    Effect.fromOption,
    Effect.mapError(() => checksFailed(message)),
  );

/** @internal */
export const commitlintCheck = (
  context: ToolContext,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* range() {
    if (Arr.isReadonlyArrayNonEmpty(context.arguments)) {
      return yield* checksFailed(
        "引数は取らない。メッセージのファイルは file、メッセージの文は message に渡す",
      );
    }
    const revisions = yield* resolveRange(context.root);
    const commits = yield* listCommits(context.root, revisions);
    return yield* lintCommitMessages(context.settings, context.root, commits);
  });

const lintFile = (context: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* file() {
    const source = yield* onlyArgument(context, "コミットメッセージのファイルを 1 つ渡す");
    const message = yield* readMessageFile(context.root, source);
    return yield* lintCommitMessages(context.settings, context.root, [{ source, message }]);
  });

const lintText = (context: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* text() {
    const message = yield* onlyArgument(context, "メッセージを引用符で囲んで 1 つ渡す");
    return yield* lintCommitMessages(context.settings, context.root, [
      { source: "message", message },
    ]);
  });

/** @internal */
export const COMMANDS: Readonly<Record<"file" | "message", ToolCommand>> = {
  file: { description: "Lints the commit message in a file (commit-msg)", run: lintFile },
  message: { description: "Lints a message given as an argument", run: lintText },
};
