import format from "@commitlint/format";
import lint from "@commitlint/lint";
import load from "@commitlint/load";
import type { LintOptions, QualifiedConfig } from "@commitlint/types";
import { Array as Arr, Effect, FileSystem, Option, Predicate, pipe, Function as Fn } from "effect";
import type { PlatformError } from "effect";

import type { CommitlintConfig } from "#/shared/config/index.ts";
import { attempt } from "#/shared/lib/attempt.ts";
import type { VpToolsError } from "#/shared/lib/errors.ts";
import type { Report } from "#/shared/lib/report.ts";

import { SUBJECT_SCRIPT_PLUGIN } from "./subject-script.ts";

const DATA_FIRST_ARITY_3 = 3;

const COMMENT_CHAR = "#";

const parserOptionsOf = (loaded: QualifiedConfig): NonNullable<LintOptions["parserOpts"]> => {
  const preset = pipe(
    Option.fromNullishOr(loaded.parserPreset),
    Option.map(({ parserOpts }) => parserOpts),
    Option.filter(Predicate.isObject),
    Option.getOrElse(() => ({})),
  );
  return { ...preset, commentChar: COMMENT_CHAR };
};

const lintOptionsOf = (loaded: QualifiedConfig): LintOptions => ({
  parserOpts: parserOptionsOf(loaded),
  plugins: { ...loaded.plugins, "vite-plus-adopt": SUBJECT_SCRIPT_PLUGIN },
  ignores: loaded.ignores ?? [],
  defaultIgnores: loaded.defaultIgnores ?? true,
});

/** @internal */
export const lintCommitMessages: {
  (
    root: string,
    messages: readonly string[],
  ): (config: CommitlintConfig) => Effect.Effect<Report, VpToolsError>;
  (
    config: CommitlintConfig,
    root: string,
    messages: readonly string[],
  ): Effect.Effect<Report, VpToolsError>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    config: CommitlintConfig,
    root: string,
    messages: readonly string[],
  ): Effect.Effect<Report, VpToolsError> =>
    Effect.gen(function* lintMessages() {
      const loaded = yield* attempt("commitlint")(() => load(config, { cwd: root }));
      const results = yield* Effect.forEach(
        messages,
        (message) =>
          attempt("commitlint")(() => lint(message, loaded.rules, lintOptionsOf(loaded))),
        { concurrency: 1 },
      );
      return {
        valid: pipe(
          results,
          Arr.every((result) => result.valid),
        ),
        output: format({ results }, { color: false }),
      };
    }),
);

/** @internal */
export const lintCommitMessageFile: {
  (
    root: string,
    messageFile: string,
  ): (
    config: CommitlintConfig,
  ) => Effect.Effect<Report, VpToolsError | PlatformError.PlatformError, FileSystem.FileSystem>;
  (
    config: CommitlintConfig,
    root: string,
    messageFile: string,
  ): Effect.Effect<Report, VpToolsError | PlatformError.PlatformError, FileSystem.FileSystem>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    config: CommitlintConfig,
    root: string,
    messageFile: string,
  ): Effect.Effect<Report, VpToolsError | PlatformError.PlatformError, FileSystem.FileSystem> =>
    Effect.gen(function* read() {
      const fs = yield* FileSystem.FileSystem;
      const message = yield* fs.readFileString(messageFile);
      return yield* lintCommitMessages(config, root, [message]);
    }),
);
