import { Array as Arr, Record as Rec, pipe } from "effect";

import type { Place } from "#/misfit/index.ts";

import type { Layer } from "./layers.ts";
import type { Override, RuleEntry } from "./settings.ts";

/**
 * @hime5 vpa-lintframe.entries.written-entry
 * @internal
 */
export interface WrittenEntry {
  readonly id: string;
  readonly entry: RuleEntry;
  readonly at: Place;
  readonly layer: number;
}

/**
 * @hime5 vpa-lintframe.entries.written-override
 * @internal
 */
export interface WrittenOverride extends Override {
  readonly at: Place;
  readonly layer: number;
}

type RulesAt = Pick<WrittenOverride, "at" | "layer" | "rules">;

const entriesAt = ({ rules, at, layer }: RulesAt): readonly WrittenEntry[] =>
  pipe(
    Rec.toEntries(rules),
    Arr.map(([id, entry]) => ({ id, entry, layer, at: [...at, "rules", id] })),
  );

/** @internal */
export const ruleEntries = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
): readonly WrittenEntry[] =>
  pipe(
    layers,
    Arr.flatMap(({ at, rules }, layer) => entriesAt({ at, layer, rules })),
  );

/** @internal */
export const overridesIn = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
): readonly WrittenOverride[] =>
  pipe(
    layers,
    Arr.flatMap(({ at, overrides }, layer) =>
      pipe(
        overrides,
        Arr.map(({ files, rules }, index) => ({
          at: [...at, "overrides", index],
          layer,
          files,
          rules,
        })),
      ),
    ),
  );

/** @internal */
export const overrideEntries = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
): readonly WrittenEntry[] => pipe(overridesIn(layers), Arr.flatMap(entriesAt));
