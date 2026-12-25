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
  String as Str,
  pipe,
} from "effect";

import type { CommitText } from "./commit-log.ts";
import type { Settings } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Outcome = ReturnType<typeof mergeOutcomes>;

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-commitlint.commitlint.config-source */
const CONFIG_SOURCE = "the commitlint key of vite.config.ts";

/** @hime5 vpa-commitlint.commitlint.file-without-settings */
const FILE_WITHOUT_SETTINGS = "package.json";

const parserOptionsOf = (loaded: QualifiedConfig): NonNullable<LintOptions["parserOpts"]> =>
  pipe(
    Option.fromNullishOr(loaded.parserPreset),
    Option.map(({ parserOpts }) => parserOpts),
    Option.filter(Predicate.isObject),
    Option.getOrElse(() => ({})),
  );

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

const lintOne =
  (loaded: QualifiedConfig) =>
  ({ source, message }: CommitText): Effect.Effect<readonly Finding[], VpaError> => {
    if (Str.isEmpty(Str.trim(message))) {
      return Effect.succeed([
        { rule: "message-empty", file: source, message: "message may not be empty" },
      ]);
    }
    return attempt("commitlint")(() => lint(message, loaded.rules, lintOptionsOf(loaded))).pipe(
      Effect.map((outcome) => findingsOf(source, outcome)),
    );
  };

/** @internal */
export const lintCommitMessages = (
  config: Settings,
  root: string,
  messages: readonly CommitText[],
): Effect.Effect<Outcome, VpaError> =>
  Effect.gen(function* lintMessages() {
    const loaded = yield* attempt("commitlint")(() => {
      validateConfig(CONFIG_SOURCE, config);
      return load(config, { cwd: root, file: FILE_WITHOUT_SETTINGS });
    });
    const findings = yield* Effect.forEach(messages, lintOne(loaded), { concurrency: 1 });
    return {
      commits: messages.length,
      rules: activeRulesOf(loaded),
      findings: Arr.flatten(findings),
    };
  });
