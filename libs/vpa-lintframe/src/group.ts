import { Array as Arr, Record as Rec, pipe } from "effect";

import type { ActiveRule } from "./active.ts";

/** @internal */
export interface Planned<Rule> {
  readonly path: string;
  readonly rules: readonly ActiveRule<Rule>[];
}

/** @stability experimental */
export interface LintGroup<Rule> {
  readonly files: readonly string[];
  readonly rules: readonly ActiveRule<Rule>[];
}

/** @hime5 vpa-lintframe.group.ids */
const ids = new Map<object, number>();

const identityOf = (value: object): number => ids.getOrInsertComputed(value, () => ids.size);

/** @hime5 vpa-lintframe.group.signatures */
const signatures = new WeakMap<readonly ActiveRule<unknown>[], string>();

const signatureOf = (rules: readonly ActiveRule<unknown>[]): string =>
  signatures.getOrInsertComputed(rules, () =>
    pipe(
      rules,
      Arr.map(({ id, options }) => `${id}#${String(identityOf(options))}`),
      Arr.join("\n"),
    ),
  );

const groupOf = <Rule>(members: readonly Planned<Rule>[]): LintGroup<Rule> => ({
  files: pipe(
    members,
    Arr.map(({ path }) => path),
  ),
  rules: Arr.match(members, { onEmpty: () => [], onNonEmpty: ([first]) => first.rules }),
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
    Arr.groupBy(({ rules }) => signatureOf(rules)),
    Rec.values,
    Arr.map(groupOf),
  );
