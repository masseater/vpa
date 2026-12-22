import { validateConfig } from "@commitlint/config-validator";
import lint from "@commitlint/lint";
import load from "@commitlint/load";
import { RuleConfigSeverity } from "@commitlint/types";
import type { LintOptions, LintOutcome, LintRuleOutcome, QualifiedConfig } from "@commitlint/types";
import type { mergeOutcomes, checksFailed } from "@r_masseater/vpa";
import { attempt } from "@r_masseater/vpa/download";
import {
  Array as Arr,
  Boolean as Bool,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  pipe,
  Function as Fn,
} from "effect";

import type { CommitText } from "./git-commits.ts";
import type { Settings } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Outcome = ReturnType<typeof mergeOutcomes>;

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-commitlint.commitlint.data-first-arity */
const DATA_FIRST_ARITY_3 = 3;

/** @hime5 vpa-commitlint.commitlint.comment-char */
const COMMENT_CHAR = "#";

/** @hime5 vpa-commitlint.commitlint.config-source */
const CONFIG_SOURCE = "the commitlint key of vite.config.ts";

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
  plugins: loaded.plugins,
  ignores: loaded.ignores ?? [],
  defaultIgnores: loaded.defaultIgnores ?? true,
});

const activeRulesOf = (loaded: QualifiedConfig): number =>
  pipe(
    Rec.values(loaded.rules),
    Arr.filter((rule) =>
      pipe(
        Option.fromUndefinedOr(rule),
        Option.map(([level]) => level),
        Option.exists((level) => level !== RuleConfigSeverity.Disabled),
      ),
    ),
    Arr.length,
  );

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

const findingsOf = (source: string, outcome: LintOutcome): readonly Finding[] =>
  pipe([...outcome.errors, ...outcome.warnings], Arr.map(outcomeFinding(source)));

/** @internal */
export const lintCommitMessages: {
  (
    root: string,
    messages: readonly CommitText[],
  ): (config: Settings) => Effect.Effect<Outcome, VpaError>;
  (
    config: Settings,
    root: string,
    messages: readonly CommitText[],
  ): Effect.Effect<Outcome, VpaError>;
} = Fn.dual(
  DATA_FIRST_ARITY_3,
  (
    config: Settings,
    root: string,
    messages: readonly CommitText[],
  ): Effect.Effect<Outcome, VpaError> =>
    Effect.gen(function* lintMessages() {
      const loaded = yield* attempt("commitlint")(() => {
        validateConfig(CONFIG_SOURCE, config);
        return load(config, { cwd: root });
      });
      const results = yield* Effect.forEach(
        messages,
        ({ source, message }) =>
          attempt("commitlint")(() => lint(message, loaded.rules, lintOptionsOf(loaded))).pipe(
            Effect.map((outcome) => ({ source, outcome })),
          ),
        { concurrency: 1 },
      );
      return {
        commits: messages.length,
        rules: activeRulesOf(loaded),
        findings: pipe(
          results,
          Arr.flatMap(({ source, outcome }) => findingsOf(source, outcome)),
        ),
      };
    }),
);
