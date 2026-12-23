import type { mergeOutcomes, checksFailed } from "@r_masseater/vpa";
import { attempt } from "@r_masseater/vpa/download";
import type { TextlintKernelDescriptor, TextlintResult } from "@textlint/kernel";
import { Effect, Path, Array as Arr, Option, pipe, Function as Fn } from "effect";
import { createLinter } from "textlint";

import type { Settings } from "./settings.ts";
import { descriptorOf } from "./textlint-descriptor.ts";
import { filesWithDirectives, recording, unusedIn } from "./unused-directives.ts";
import type { Recording, Unused } from "./unused-directives.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Outcome = ReturnType<typeof mergeOutcomes>;

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-textlint.textlint.data-first-arity */
const DATA_FIRST_ARITY_3 = 3;

/** @hime5 vpa-textlint.textlint.no-rules */
const NO_RULES = 0;

const unusedOf = (
  config: Settings,
  descriptor: TextlintKernelDescriptor,
  recorder: Recording,
): Effect.Effect<readonly Unused[], VpaError> => {
  const ignored = recorder.ignored();
  if (config.reportUnusedDirectives !== true || Arr.isReadonlyArrayEmpty(ignored)) {
    return Effect.succeed([]);
  }
  const bare = descriptor.shallowMerge({ filterRules: [] });
  return attempt("textlint")(() =>
    createLinter({ descriptor: bare }).lintFiles([...filesWithDirectives(ignored)]),
  ).pipe(Effect.map((unfiltered) => unusedIn({ unfiltered, ignored })));
};

const wrapperOf = (config: Settings, recorder: Recording): Recording["wrap"] =>
  pipe(
    Option.liftPredicate(recorder.wrap, () => config.reportUnusedDirectives === true),
    Option.getOrElse(() => Fn.identity),
  );

/** @hime5 vpa-textlint.textlint.unused-directive */
const UNUSED_DIRECTIVE = "unused-directive";

/** @hime5 vpa-textlint.textlint.located */
interface Located {
  readonly relative: (file: string) => string;
}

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
        fix: pipe(
          Option.fromUndefinedOr(message.fix),
          Option.map(({ range, text }): Finding["fix"] => ({ range, text })),
          Option.getOrUndefined,
        ),
      })),
    );

const unusedFinding =
  ({ relative }: Located) =>
  ({ file, line, column, message }: Unused): Finding => ({
    rule: UNUSED_DIRECTIVE,
    file: relative(file),
    line,
    column,
    message,
  });

/** @hime5 vpa-textlint.textlint.linted */
interface Linted {
  readonly located: Located;
  readonly results: readonly TextlintResult[];
  readonly unused: readonly Unused[];
  readonly rules: number;
}

const outcomeOf = ({ located, results, unused, rules }: Linted): Outcome => ({
  files: results.length,
  rules,
  findings: [
    ...pipe(results, Arr.flatMap(messageFindings(located))),
    ...pipe(unused, Arr.map(unusedFinding(located))),
  ],
});

const lintListed = (
  config: Settings,
  root: string,
  files: Arr.NonEmptyReadonlyArray<string>,
): Effect.Effect<Outcome, VpaError, Path.Path> =>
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
    return outcomeOf({
      located: { relative },
      results,
      unused,
      rules: descriptor.rule.descriptors.length,
    });
  });

/** @internal */
export const lintTexts: {
  (
    root: string,
    files: readonly string[],
  ): (config: Settings) => Effect.Effect<Outcome, VpaError, Path.Path>;
  (
    config: Settings,
    root: string,
    files: readonly string[],
  ): Effect.Effect<Outcome, VpaError, Path.Path>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    config: Settings,
    root: string,
    files: readonly string[],
  ): Effect.Effect<Outcome, VpaError, Path.Path> =>
    Arr.match(files, {
      onEmpty: () =>
        Effect.succeed(
          outcomeOf({
            located: { relative: Fn.identity },
            results: [],
            unused: [],
            rules: NO_RULES,
          }),
        ),
      onNonEmpty: (listed) => lintListed(config, root, listed),
    }),
);
