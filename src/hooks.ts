import { Effect, FileSystem, Function as Fn, Option, Array as Arr, pipe } from "effect";
import type { PlatformError } from "effect";

import { lintCommitMessages } from "#/check-text/index.ts";
import type { CommandEffect } from "#/command.ts";
import { checksFailed } from "#/errors.ts";
import { finish } from "#/output.ts";
import { scanStagedSecrets } from "#/scan-secrets/index.ts";
import { loadSection } from "#/vite-config/index.ts";

import { prePush } from "./pre-push.ts";
import { prepare } from "./prepare.ts";

/**
 * Help text listing the vpa command and each git hook flag.
 * @hime5 vite-plus-adopt.hooks.usage-text
 */
const USAGE = pipe(
  [
    "Usage: vpa                       run every check configured in vite.config.ts",
    "       vpa --prepare             install the skills and tools in vite.config.ts (prepare)",
    "       vpa --staged              scan the staged changes for secrets (pre-commit)",
    "       vpa --commit-msg <file>   lint a commit message (commit-msg)",
    "       vpa --message <text>      lint a message",
    "       vpa --pre-push            refuse to push a ref other than the checked-out commit (pre-push)",
  ],
  Arr.join("\n"),
);

/**
 * Failure that prints the help text, for an unknown flag or a missing argument.
 * @internal
 * @hime5 vite-plus-adopt.hooks.usage
 */
export const usage: CommandEffect = Effect.fail(checksFailed(USAGE));

/**
 * Scans the staged changes for secrets with the h56m settings, for the pre-commit hook.
 * @internal
 */
export const stagedSecrets = (root: string): CommandEffect =>
  loadSection(root, "h56m").pipe(
    Effect.flatMap((config) => scanStagedSecrets(config, root)),
    Effect.flatMap(finish),
  );

/**
 * Lints one message with the commitlint settings, given how to obtain it and how to name its
 * source.
 */
const lintMessage =
  (
    toMessage: (
      argument: string,
    ) => Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem>,
    sourceOf: (argument: string) => string,
  ) =>
  (argument: string) =>
  (root: string): CommandEffect =>
    Effect.gen(function* lintGiven() {
      const message = yield* toMessage(argument);
      const config = yield* loadSection(root, "commitlint");
      const report = yield* lintCommitMessages(config, root, [
        { source: sourceOf(argument), message },
      ]);
      return yield* finish(report);
    });

/** Reads a commit message from a file. */
const readMessage = (
  file: string,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.readFileString(file)));

/**
 * Lints the commit message in a file, for the commit-msg hook.
 * @internal
 */
export const lintMessageFile = lintMessage(readMessage, Fn.identity);

/**
 * Lints a message given on the command line.
 * @internal
 */
export const lintMessageText = lintMessage(Effect.succeed, () => "message");

/** Adapts a hook that needs one argument, printing usage when it is missing. */
const withArgument =
  (hook: (argument: string) => (root: string) => CommandEffect) =>
  (root: string, rest: readonly string[]): CommandEffect =>
    pipe(
      Arr.head(rest),
      Option.match({ onNone: () => usage, onSome: (argument) => hook(argument)(root) }),
    );

/**
 * Hook to run for each vpa flag.
 * @internal
 * @hime5 vite-plus-adopt.hooks.hooks
 */
export const HOOKS: Readonly<
  Record<string, (root: string, rest: readonly string[]) => CommandEffect>
> = {
  "--prepare": prepare,
  "--staged": stagedSecrets,
  "--commit-msg": withArgument(lintMessageFile),
  "--message": withArgument(lintMessageText),
  "--pre-push": prePush,
};
