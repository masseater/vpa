import { Array as Arr, pipe } from "effect";

import type { Place } from "#/misfit/index.ts";

import type { LintSettings, NativePlugin, Override, Plugin, RuleEntry } from "./settings.ts";

/** @internal */
export interface Layer<Rule, Own> {
  readonly at: Place;
  readonly settings: LintSettings<Rule, Own>;
  readonly plugins: Readonly<Record<string, Plugin<Rule> | NativePlugin>>;
  readonly rules: Readonly<Record<string, RuleEntry>>;
  readonly overrides: readonly Override[];
  readonly ignores: readonly string[];
}

/** @internal */
export const layersOf = <Rule, Own>(
  settings: LintSettings<Rule, Own>,
  at: Place = [],
): Arr.NonEmptyReadonlyArray<Layer<Rule, Own>> =>
  pipe(
    settings.extends ?? [],
    Arr.flatMap((base, index) => layersOf(base, [...at, "extends", index])),
    Arr.append({
      at,
      settings,
      plugins: settings.plugins ?? {},
      rules: settings.rules ?? {},
      overrides: settings.overrides ?? [],
      ignores: settings.ignores ?? [],
    }),
  );
