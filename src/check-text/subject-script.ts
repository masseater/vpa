import type { Plugin, RuleConfigCondition, RuleOutcome, SyncRule } from "@commitlint/types";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 vite-plus-adopt.subject-script.always Rule condition meaning the subject must contain a character of the listed scripts. */
const ALWAYS: RuleConfigCondition = "always";

const scriptPattern = (script: string): RegExp => new RegExp(`\\p{Script=${script}}`, "u");

const usesAny =
  (scripts: readonly string[]) =>
  (subject: string): boolean =>
    pipe(
      scripts,
      Arr.some((script) => scriptPattern(script).test(subject)),
    );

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

/** @internal */
export const subjectScript: SyncRule<readonly string[]> = (parsed, when = ALWAYS, value = []) =>
  pipe(
    Option.fromNullishOr(parsed["subject"]),
    Option.filter(Str.isNonEmpty),
    Option.match({
      onNone: (): RuleOutcome => [true],
      onSome: (subject) => outcomeOf(when, value, usesAny(value)(subject)),
    }),
  );

/** @hime5 vite-plus-adopt.subject-script.plugin Commitlint plugin that registers the subject script rule. @internal */
export const SUBJECT_SCRIPT_PLUGIN: Plugin = { rules: { "subject-script": subjectScript } };
