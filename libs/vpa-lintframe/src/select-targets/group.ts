import { Array as Arr, Record as Rec, pipe } from "effect";

import type { ActiveRule, RulesFor } from "#/resolve-rules/index.ts";

/** @internal */
export interface Planned<Rule> extends RulesFor<Rule> {
  readonly path: string;
}

/** @stability experimental */
export interface LintGroup<Rule> {
  readonly files: readonly string[];
  readonly rules: readonly ActiveRule<Rule>[];
}

const groupOf = <Rule>(members: Arr.NonEmptyReadonlyArray<Planned<Rule>>): LintGroup<Rule> => ({
  files: pipe(
    members,
    Arr.map(({ path }) => path),
  ),
  rules: Arr.headNonEmpty(members).rules,
});

/** @internal */
export const filesIn = (groups: readonly LintGroup<unknown>[]): readonly string[] =>
  pipe(
    groups,
    Arr.flatMap(({ files }) => files),
  );

/** @internal */
export const grouped = <Rule>(planned: readonly Planned<Rule>[]): readonly LintGroup<Rule>[] =>
  pipe(
    planned,
    Arr.filter(({ rules }) => Arr.isReadonlyArrayNonEmpty(rules)),
    Arr.groupBy(({ written }) => written),
    Rec.values,
    Arr.map(groupOf),
  );
