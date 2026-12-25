import { Array as Arr, Effect, Formatter, Predicate, pipe } from "effect";

import type { ActiveRule } from "./active.ts";
import { digestOf } from "./digest.ts";

/** @internal */
export interface RuleSet<Rule> {
  readonly rules: readonly ActiveRule<Rule>[];
  readonly readingOthers: readonly ActiveRule<Rule>[];
  readonly ids: ReadonlySet<string>;
  readonly digest: string;
}

const readsOtherFiles = ({ rule }: ActiveRule<unknown>): boolean =>
  Predicate.hasProperty(rule, "meta") &&
  Predicate.hasProperty(rule.meta, "readsOtherFiles") &&
  rule.meta.readsOtherFiles === true;

/** @internal */
export const ruleSetOf = <Rule>(
  rules: readonly ActiveRule<Rule>[],
): Effect.Effect<RuleSet<Rule>> => {
  const written = pipe(
    rules,
    Arr.map(({ id, options }) => [id, options]),
    Formatter.format,
  );
  return digestOf(written).pipe(
    Effect.map((digest) => ({
      rules,
      readingOthers: pipe(rules, Arr.filter(readsOtherFiles)),
      ids: new Set(
        pipe(
          rules,
          Arr.map(({ id }) => id),
        ),
      ),
      digest,
    })),
  );
};
