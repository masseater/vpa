import { Array as Arr, Formatter, Predicate, pipe } from "effect";

import type { ActiveRule, RulesFor } from "#/resolve-rules/index.ts";

/** @internal */
export interface RuleSet<Rule> {
  readonly whole: RulesFor<Rule>;
  readonly readingOthers: RulesFor<Rule>;
  readonly ids: ReadonlySet<string>;
}

const readsOtherFiles = ({ rule }: ActiveRule<unknown>): boolean =>
  Predicate.hasProperty(rule, "meta") &&
  Predicate.hasProperty(rule.meta, "readsOtherFiles") &&
  rule.meta.readsOtherFiles === true;

const idsOf = (rules: readonly ActiveRule<unknown>[]): readonly string[] =>
  pipe(
    rules,
    Arr.map(({ id }) => id),
  );

const readingOthersIn = <Rule>(whole: RulesFor<Rule>): RulesFor<Rule> => {
  const rules = pipe(whole.rules, Arr.filter(readsOtherFiles));
  if (Arr.length(rules) === Arr.length(whole.rules)) {
    return whole;
  }
  return { rules, written: Formatter.format({ only: idsOf(rules), of: whole.written }) };
};

/** @internal */
export const ruleSetOf = <Rule>({ rules, written }: RulesFor<Rule>): RuleSet<Rule> => {
  const whole = { rules, written };
  return { whole, readingOthers: readingOthersIn(whole), ids: new Set(idsOf(rules)) };
};
