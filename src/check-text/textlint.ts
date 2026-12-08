import type { TextlintKernelDescriptor, TextlintResult } from "@textlint/kernel";
import { Effect, Path, Array as Arr, Option, pipe, Function as Fn } from "effect";
import { createLinter } from "textlint";

import { attempt } from "#/attempt.ts";
import type { TextlintConfig } from "#/config/index.ts";
import type { VpToolsError } from "#/errors.ts";
import type { Finding, Report } from "#/report.ts";

import { descriptorOf } from "./textlint-descriptor.ts";
import { filesWithDirectives, recording, unusedIn } from "./unused-directives.ts";
import type { Recording, Unused } from "./unused-directives.ts";

/**
 * Argument count that marks a data-first call of the dual lint function.
 * @hime5 vite-plus-adopt.textlint.data-first-arity
 */
const DATA_FIRST_ARITY_3 = 3;

/**
 * Finds disable directives that silenced nothing by linting again without filters, only when the
 * config asks for it.
 */
const unusedOf = (
  config: TextlintConfig,
  descriptor: TextlintKernelDescriptor,
  recorder: Recording,
): Effect.Effect<readonly Unused[], VpToolsError> => {
  const ignored = recorder.ignored();
  if (config.reportUnusedDirectives !== true || Arr.isReadonlyArrayEmpty(ignored)) {
    return Effect.succeed([]);
  }
  const bare = descriptor.shallowMerge({ filterRules: [] });
  return attempt("textlint")(() =>
    createLinter({ descriptor: bare }).lintFiles([...filesWithDirectives(ignored)]),
  ).pipe(Effect.map((unfiltered) => unusedIn({ unfiltered, ignored })));
};

/**
 * Chooses the rule wrapper that records directives when unused directives are reported, and leaves
 * rules as they are otherwise.
 */
const wrapperOf = (config: TextlintConfig, recorder: Recording): Recording["wrap"] =>
  pipe(
    Option.liftPredicate(recorder.wrap, () => config.reportUnusedDirectives === true),
    Option.getOrElse(() => Fn.identity),
  );

/**
 * Rule name reported for a disable directive that silenced nothing.
 * @hime5 vite-plus-adopt.textlint.unused-directive
 */
const UNUSED_DIRECTIVE = "unused-directive";

/** Turns absolute file paths into paths relative to the repository for findings. */
interface Located {
  readonly relative: (file: string) => string;
}

/** Converts the messages of one textlint result into findings. */
const messageFindings =
  ({ relative }: Located) =>
  (result: TextlintResult): readonly Finding[] =>
    pipe(
      result.messages,
      Arr.map((message) => ({
        rule: message.ruleId,
        file: relative(result.filePath),
        line: message.loc.start.line,
        column: message.loc.start.column,
        message: message.message,
      })),
    );

/** Converts an unused directive into a finding. */
const unusedFinding =
  ({ relative }: Located) =>
  ({ file, line, column, message }: Unused): Finding => ({
    rule: UNUSED_DIRECTIVE,
    file: relative(file),
    line,
    column,
    message,
  });

/**
 * Builds the report from textlint findings and unused directives, valid only when there are none.
 */
const reportOf = (
  located: Located,
  results: readonly TextlintResult[],
  unused: readonly Unused[],
): Report => {
  const findings = [
    ...pipe(results, Arr.flatMap(messageFindings(located))),
    ...pipe(unused, Arr.map(unusedFinding(located))),
  ];
  return { valid: Arr.isReadonlyArrayEmpty(findings), findings };
};

/**
 * Runs textlint over text files with the repository's config and reports findings, including unused
 * disable directives.
 * @internal
 */
export const lintTexts: {
  (
    root: string,
    files: readonly string[],
  ): (config: TextlintConfig) => Effect.Effect<Report, VpToolsError, Path.Path>;
  (
    config: TextlintConfig,
    root: string,
    files: readonly string[],
  ): Effect.Effect<Report, VpToolsError, Path.Path>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    config: TextlintConfig,
    root: string,
    files: readonly string[],
  ): Effect.Effect<Report, VpToolsError, Path.Path> =>
    Effect.gen(function* lint() {
      const path = yield* Path.Path;
      yield* attempt("textlint")(() => import("vite-plus/register"));
      const recorder = recording();
      const descriptor = yield* descriptorOf({
        root,
        config,
        wrap: wrapperOf(config, recorder),
      });
      const absolute = pipe(
        files,
        Arr.map((file) => path.join(root, file)),
      );
      const results = yield* attempt("textlint")(() =>
        createLinter({ descriptor }).lintFiles([...absolute]),
      );
      const unused = yield* unusedOf(config, descriptor, recorder);
      const relative = (file: string): string => path.relative(root, file);
      return reportOf({ relative }, results, unused);
    }),
);
