import type { Plugin, RuleConfigCondition, RuleOutcome, SyncRule } from "@commitlint/types";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/**
 * Rule condition meaning the subject must contain a character of the listed scripts.
 * @hime5 vite-plus-adopt.subject-script.always
 */
const ALWAYS: RuleConfigCondition = "always";

/** Matches any character of a Unicode script, such as Han or Hiragana. */
const scriptPattern = (script: string): RegExp => new RegExp(`\\p{Script=${script}}`, "u");

/** Tells whether a commit subject contains a character of any listed script. */
const usesAny =
  (scripts: readonly string[]) =>
  (subject: string): boolean =>
    pipe(
      scripts,
      Arr.some((script) => scriptPattern(script).test(subject)),
    );

/**
 * Turns whether a listed script was found into a commitlint result and message for the always or
 * never condition.
 */
const outcomeOf = (
  when: RuleConfigCondition,
  scripts: readonly string[],
  used: boolean,
): RuleOutcome => {
  const named = Arr.join(scripts, ", ");
  if (when === ALWAYS) {
    return [used, `subject must contain a character of ${named}`];
  }
  return [!used, `subject must not contain a character of ${named}`];
};

/**
 * Commitlint rule that requires or forbids characters of given writing systems in the commit
 * subject, passing an empty subject.
 * @internal
 */
export const subjectScript: SyncRule<readonly string[]> = (parsed, when = ALWAYS, value = []) =>
  pipe(
    Option.fromNullishOr(parsed["subject"]),
    Option.filter(Str.isNonEmpty),
    Option.match({
      onNone: (): RuleOutcome => [true],
      onSome: (subject) => outcomeOf(when, value, usesAny(value)(subject)),
    }),
  );

/**
 * Commitlint plugin that registers the subject script rule.
 * @internal
 * @hime5 vite-plus-adopt.subject-script.plugin
 */
export const SUBJECT_SCRIPT_PLUGIN: Plugin = { rules: { "subject-script": subjectScript } };
