import { Array as Arr, Match, Option, Record as Rec, pipe } from "effect";

import type { Layer } from "./layers.ts";
import type { Override, RuleEntry, RuleOptions } from "./settings.ts";
import { NO_OPTIONS } from "./written-options.ts";

/**
 * @hime5 vpa-lintframe.fold.folded-rule
 * @internal
 */
export interface FoldedRule {
  readonly isOn: boolean;
  readonly options: RuleOptions;
}

/**
 * @hime5 vpa-lintframe.fold.folded-rules
 * @internal
 */
export type FoldedRules = Readonly<Record<string, FoldedRule>>;

/**
 * @hime5 vpa-lintframe.fold.folded
 * @internal
 */
export interface Folded {
  readonly rules: FoldedRules;
  readonly overrides: readonly Override[];
  readonly ignores: readonly string[];
}

const foldedOver = (lower: Option.Option<FoldedRule>, upper: RuleEntry): FoldedRule =>
  Match.value(upper).pipe(
    Match.when(Match.string, (severity) => ({
      isOn: severity === "error",
      options: Option.match(lower, {
        onNone: () => NO_OPTIONS,
        onSome: ({ options }) => options,
      }),
    })),
    Match.orElse(([, options]) => ({ isOn: true, options })),
  );

/** @internal */
export const foldRules = (
  lowest: FoldedRules,
  layers: readonly Readonly<Record<string, RuleEntry>>[],
): FoldedRules => {
  const folded: Record<string, FoldedRule> = { ...lowest };
  for (const [id, upper] of pipe(layers, Arr.flatMap(Rec.toEntries))) {
    folded[id] = foldedOver(Rec.get(folded, id), upper);
  }
  return folded;
};

/** @internal */
export const fold = <Rule, Own>(layers: readonly Layer<Rule, Own>[]): Folded => ({
  rules: foldRules(
    {},
    pipe(
      layers,
      Arr.map(({ rules }) => rules),
    ),
  ),
  overrides: pipe(
    layers,
    Arr.flatMap(({ overrides }) => overrides),
  ),
  ignores: pipe(
    layers,
    Arr.flatMap(({ ignores }) => ignores),
  ),
});
