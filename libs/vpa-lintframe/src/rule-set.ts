import { Array as Arr, Predicate, pipe } from "effect";

import type { ActiveRule } from "./active.ts";

/** @internal */
export interface RuleSet<Rule> {
  readonly rules: readonly ActiveRule<Rule>[];
  readonly readingOthers: readonly ActiveRule<Rule>[];
  readonly ids: ReadonlySet<string>;
}

const readsOtherFiles = ({ rule }: ActiveRule<unknown>): boolean =>
  Predicate.hasProperty(rule, "meta") &&
  Predicate.hasProperty(rule.meta, "readsOtherFiles") &&
  rule.meta.readsOtherFiles === true;

/** @internal */
export const ruleSetOf = <Rule>(rules: readonly ActiveRule<Rule>[]): RuleSet<Rule> => ({
  rules,
  readingOthers: pipe(rules, Arr.filter(readsOtherFiles)),
  ids: new Set(
    pipe(
      rules,
      Arr.map(({ id }) => id),
    ),
  ),
});
