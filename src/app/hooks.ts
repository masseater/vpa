import { Effect, FileSystem, Function as Fn, Option, Array as Arr, pipe } from "effect";
import type { PlatformError } from "effect";

import { loadSection } from "#/entities/vite-config/index.ts";
import { lintCommitMessages } from "#/features/check-text/index.ts";
import { scanStagedSecrets } from "#/features/scan-secrets/index.ts";
import type { CommandEffect } from "#/shared/lib/command.ts";
import { checksFailed } from "#/shared/lib/errors.ts";
import { finish } from "#/shared/lib/output.ts";

import { prePush } from "./pre-push.ts";
import { prepare } from "./prepare.ts";
import { runChecks } from "./run-checks.ts";

const USAGE = pipe(
  [
    "Usage: vpa                       run every check configured in vite.config.ts",
    "       vpa --check <name>        run only this check, such as fallow",
    "       vpa --skip <name>         run every check but this one",
    "       vpa --prepare             install the skills and tools in vite.config.ts (prepare)",
    "       vpa --staged              scan the staged changes for secrets (pre-commit)",
    "       vpa --commit-msg <file>   lint a commit message (commit-msg)",
    "       vpa --message <text>      lint a message",
    "       vpa --pre-push            refuse to push a ref other than the checked-out commit (pre-push)",
  ],
  Arr.join("\n"),
);

/** @internal */
export const usage: CommandEffect = Effect.fail(checksFailed(USAGE));

/** @internal */
export const stagedSecrets = (root: string): CommandEffect =>
  loadSection(root, "h56m").pipe(
    Effect.flatMap((config) => scanStagedSecrets(config, root)),
    Effect.flatMap(finish),
  );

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

const readMessage = (
  file: string,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.readFileString(file)));

/** @internal */
export const lintMessageFile = lintMessage(readMessage, Fn.identity);

/** @internal */
export const lintMessageText = lintMessage(Effect.succeed, () => "message");

/** @internal */
export const onlyCheck =
  (name: string) =>
  (root: string): CommandEffect =>
    runChecks(root, (check) => check === name);

/** @internal */
export const skipCheck =
  (name: string) =>
  (root: string): CommandEffect =>
    runChecks(root, (check) => check !== name);

const withArgument =
  (hook: (argument: string) => (root: string) => CommandEffect) =>
  (root: string, rest: readonly string[]): CommandEffect =>
    pipe(
      Arr.head(rest),
      Option.match({ onNone: () => usage, onSome: (argument) => hook(argument)(root) }),
    );

/** @internal */
export const HOOKS: Readonly<
  Record<string, (root: string, rest: readonly string[]) => CommandEffect>
> = {
  "--prepare": prepare,
  "--staged": stagedSecrets,
  "--commit-msg": withArgument(lintMessageFile),
  "--message": withArgument(lintMessageText),
  "--pre-push": prePush,
  "--check": withArgument(onlyCheck),
  "--skip": withArgument(skipCheck),
};
