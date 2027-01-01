import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, pipe } from "effect";

import type { NativeRule } from "#/addon/index.ts";
import { activeRules } from "#/resolve-rules/index.ts";
import type { Prepared } from "#/resolve-rules/index.ts";

import type { Planned } from "./group.ts";

export interface Selection<Rule, Own> {
  readonly files: readonly string[];
  readonly prepared: Prepared<Rule, Own>;
}

/** @internal */
export const isTargetOf = <Rule, Own>({
  files,
  prepared: { folded },
}: Selection<Rule, Own>): ((path: string) => boolean) => {
  const isSelected = selects(files);
  const isIgnored = selects(folded.ignores);
  return (path) => isSelected(path) && !isIgnored(path);
};

/** @internal */
export const plannedAmong =
  <Rule, Own>(selection: Selection<Rule, Own>) =>
  (listed: readonly string[]): readonly Planned<Rule | NativeRule>[] => {
    const rulesFor = activeRules(selection.prepared);
    return pipe(
      listed,
      Arr.filter(isTargetOf(selection)),
      Arr.map((path) => {
        const { rules, written } = rulesFor(path);
        return { path, rules, written };
      }),
    );
  };
