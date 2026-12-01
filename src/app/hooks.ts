import { Effect, FileSystem, Option, Array as Arr, pipe } from "effect";
import type { PlatformError } from "effect";

import { loadSection } from "#/entities/vite-config/index.ts";
import { checkPushedRefs } from "#/features/check-pushed-refs/index.ts";
import { lintCommitMessages } from "#/features/check-text/index.ts";
import { scanStagedSecrets } from "#/features/scan-secrets/index.ts";
import { runCi } from "#/features/sync-ci/index.ts";
import type { CommandEffect } from "#/shared/lib/command.ts";
import { checksFailed } from "#/shared/lib/errors.ts";
import { finish } from "#/shared/lib/output.ts";

import { prepare } from "./prepare.ts";

const USAGE = pipe(
  [
    "Usage: vpa                       run every check configured in vite.config.ts",
    "       vpa ci                    put the shared setup action into every job and workflow that runs vp, and drop the hand-written Actions caches",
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
  ) =>
  (argument: string) =>
  (root: string): CommandEffect =>
    Effect.gen(function* lintGiven() {
      const message = yield* toMessage(argument);
      const config = yield* loadSection(root, "commitlint");
      const report = yield* lintCommitMessages(config, root, [message]);
      return yield* finish(report);
    });

const readMessage = (
  file: string,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.readFileString(file)));

/** @internal */
export const lintMessageFile = lintMessage(readMessage);

/** @internal */
export const lintMessageText = lintMessage(Effect.succeed);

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
  ci: runCi,
  "--prepare": prepare,
  "--staged": stagedSecrets,
  "--commit-msg": withArgument(lintMessageFile),
  "--message": withArgument(lintMessageText),
  "--pre-push": checkPushedRefs,
};
