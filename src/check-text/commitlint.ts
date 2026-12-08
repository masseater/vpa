import lint from "@commitlint/lint";
import load from "@commitlint/load";
import { RuleConfigSeverity } from "@commitlint/types";
import type { LintOptions, LintOutcome, LintRuleOutcome, QualifiedConfig } from "@commitlint/types";
import {
  Array as Arr,
  Boolean as Bool,
  Effect,
  FileSystem,
  Option,
  Predicate,
  pipe,
  Function as Fn,
} from "effect";
import type { PlatformError } from "effect";

import { attempt } from "#/attempt.ts";
import type { CommitlintConfig } from "#/config/index.ts";
import type { VpToolsError } from "#/errors.ts";
import type { CommitText } from "#/git.ts";
import type { Finding, Report } from "#/report.ts";

import { SUBJECT_SCRIPT_PLUGIN } from "./subject-script.ts";

/**
 * Argument count at which the dual commit linting functions are called data-first with the config
 * leading.
 * @hime5 vite-plus-adopt.commitlint.data-first-arity
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * Character that starts a comment line in a commit message, so commitlint skips git's template
 * comments.
 * @hime5 vite-plus-adopt.commitlint.comment-char
 */
const COMMENT_CHAR = "#";

/** Takes the parser settings of the loaded config's preset and adds the comment character. */
const parserOptionsOf = (loaded: QualifiedConfig): NonNullable<LintOptions["parserOpts"]> => {
  const preset = pipe(
    Option.fromNullishOr(loaded.parserPreset),
    Option.map(({ parserOpts }) => parserOpts),
    Option.filter(Predicate.isObject),
    Option.getOrElse(() => ({})),
  );
  return { ...preset, commentChar: COMMENT_CHAR };
};

/**
 * Builds the options commitlint lints with from the loaded config, adding the plugin that checks
 * the subject's script.
 */
const lintOptionsOf = (loaded: QualifiedConfig): LintOptions => ({
  parserOpts: parserOptionsOf(loaded),
  plugins: { ...loaded.plugins, "vite-plus-adopt": SUBJECT_SCRIPT_PLUGIN },
  ignores: loaded.ignores ?? [],
  defaultIgnores: loaded.defaultIgnores ?? true,
});

/**
 * Turns one failed commitlint rule into a finding for the message source, marking warnings as such.
 */
const outcomeFinding =
  (source: string) =>
  ({ name, message, level }: LintRuleOutcome): Finding => ({
    rule: name,
    file: source,
    message: Bool.match(level === RuleConfigSeverity.Warning, {
      onTrue: () => `${message} (warning)`,
      onFalse: () => message,
    }),
  });

/** Collects the errors and warnings commitlint reported for one message as findings. */
const findingsOf = (source: string, outcome: LintOutcome): readonly Finding[] =>
  pipe([...outcome.errors, ...outcome.warnings], Arr.map(outcomeFinding(source)));

/**
 * Loads the commitlint config from the repository and checks each commit message against it, valid
 * only when every message passes.
 * @internal
 */
export const lintCommitMessages: {
  (
    root: string,
    messages: readonly CommitText[],
  ): (config: CommitlintConfig) => Effect.Effect<Report, VpToolsError>;
  (
    config: CommitlintConfig,
    root: string,
    messages: readonly CommitText[],
  ): Effect.Effect<Report, VpToolsError>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    config: CommitlintConfig,
    root: string,
    messages: readonly CommitText[],
  ): Effect.Effect<Report, VpToolsError> =>
    Effect.gen(function* lintMessages() {
      const loaded = yield* attempt("commitlint")(() => load(config, { cwd: root }));
      const results = yield* Effect.forEach(
        messages,
        ({ source, message }) =>
          attempt("commitlint")(() => lint(message, loaded.rules, lintOptionsOf(loaded))).pipe(
            Effect.map((outcome) => ({ source, outcome })),
          ),
        { concurrency: 1 },
      );
      return {
        valid: pipe(
          results,
          Arr.every(({ outcome }) => outcome.valid),
        ),
        findings: pipe(
          results,
          Arr.flatMap(({ source, outcome }) => findingsOf(source, outcome)),
        ),
      };
    }),
);

/**
 * Reads a commit message from a file, as the commit-msg hook passes it, and checks it with
 * commitlint.
 * @internal
 */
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
      return yield* lintCommitMessages(config, root, [{ source: messageFile, message }]);
    }),
);
