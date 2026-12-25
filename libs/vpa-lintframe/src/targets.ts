import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, pipe } from "effect";

import { activeRules } from "./active.ts";
import type { Planned } from "./group.ts";
import type { NativeRule } from "./native-rule.ts";
import type { Prepared } from "./prepare.ts";

export interface Selection<Rule, Own> {
  readonly files: readonly string[];
  readonly prepared: Prepared<Rule, Own>;
}

/** @internal */
export const plannedAmong =
  <Rule, Own>({ files, prepared: { folded, plugins } }: Selection<Rule, Own>) =>
  (listed: readonly string[]): readonly Planned<Rule | NativeRule>[] => {
    const isSelected = selects(files);
    const isIgnored = selects(folded.ignores);
    const rulesFor = activeRules(folded, plugins);
    return pipe(
      listed,
      Arr.filter((path) => isSelected(path) && !isIgnored(path)),
      Arr.map((path) => ({ path, rules: rulesFor(path) })),
    );
  };
