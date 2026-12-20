import { Array as Arr, Match, Option, Record as Rec, pipe } from "effect";

import type {
  LintSettings,
  NativePlugin,
  Override,
  Plugin,
  RuleEntry,
  RuleOptions,
} from "./settings.ts";

/**
 * @hime5 vpa-lintframe.fold.folded
 * @internal
 */
export interface Folded<Rule, Own> {
  readonly own: Own;
  readonly plugins: Readonly<Record<string, Plugin<Rule> | NativePlugin>>;
  readonly rules: Readonly<Record<string, RuleEntry>>;
  readonly overrides: readonly Override[];
  readonly ignores: readonly string[];
}

const optionsOf = (entry: RuleEntry): Option.Option<RuleOptions> =>
  Match.value(entry).pipe(
    Match.when(Match.string, () => Option.none()),
    Match.orElse(([, options]) => Option.some(options)),
  );

const overridden = (lower: RuleEntry, upper: RuleEntry): RuleEntry =>
  Match.value(upper).pipe(
    Match.when("error", (): RuleEntry =>
      Option.match(optionsOf(lower), {
        onNone: () => upper,
        onSome: (options): RuleEntry => ["error", options],
      }),
    ),
    Match.orElse(() => upper),
  );

/** @internal */
export const foldedRules = (
  layers: readonly (Readonly<Record<string, RuleEntry>> | undefined)[],
): Readonly<Record<string, RuleEntry>> => {
  const folded: Record<string, RuleEntry> = {};
  for (const [id, upper] of pipe(
    layers,
    Arr.flatMap((layer) => Rec.toEntries(layer ?? {})),
  )) {
    folded[id] = Option.match(Rec.get(folded, id), {
      onNone: () => upper,
      onSome: (lower) => overridden(lower, upper),
    });
  }
  return folded;
};

const layersOf = <Rule, Own>(
  settings: LintSettings<Rule, Own>,
): readonly LintSettings<Rule, Own>[] => [
  ...pipe(settings.extends ?? [], Arr.flatMap(layersOf)),
  settings,
];

const mergedRecords = <Value>(
  records: readonly (Readonly<Record<string, Value>> | undefined)[],
): Readonly<Record<string, Value>> =>
  pipe(
    records,
    Arr.flatMap((record) => Rec.toEntries(record ?? {})),
    Rec.fromEntries,
  );

const ownOf = <Rule, Own>(
  layers: readonly LintSettings<Rule, Own>[],
  settings: LintSettings<Rule, Own>,
): Own => {
  const own = { ...settings };
  for (const layer of layers) {
    Object.assign(own, layer);
  }
  return own;
};

/** @internal */
export const fold = <Rule, Own>(settings: LintSettings<Rule, Own>): Folded<Rule, Own> => {
  const layers = layersOf(settings);
  return {
    own: ownOf(layers, settings),
    plugins: mergedRecords(
      pipe(
        layers,
        Arr.map((layer) => layer.plugins),
      ),
    ),
    rules: foldedRules(
      pipe(
        layers,
        Arr.map((layer) => layer.rules),
      ),
    ),
    overrides: pipe(
      layers,
      Arr.flatMap((layer) => layer.overrides ?? []),
    ),
    ignores: pipe(
      layers,
      Arr.flatMap((layer) => layer.ignores ?? []),
    ),
  };
};
