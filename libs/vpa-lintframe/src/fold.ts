import { Array as Arr, Match, Option, Predicate, Record as Rec, pipe } from "effect";

import type {
  LintSettings,
  NativePlugin,
  Override,
  Plugin,
  RuleEntry,
  RuleOptions,
} from "./settings.ts";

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

/** @internal */
export interface Folded<Rule, Own> {
  readonly own: Own;
  readonly plugins: Readonly<Record<string, Plugin<Rule> | NativePlugin>>;
  readonly rules: FoldedRules;
  readonly overrides: readonly Override[];
  readonly ignores: readonly string[];
}

/** @hime5 vpa-lintframe.fold.no-options */
const NO_OPTIONS: RuleOptions = {};

/** @hime5 vpa-lintframe.fold.shared-fields */
const SHARED_FIELDS = ["extends", "plugins", "rules", "overrides", "ignores"];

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

const isPlainObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isObject(value) && Object.getPrototypeOf(value) === Object.prototype;

const layered = (lower: unknown, upper: unknown): unknown => {
  if (isPlainObject(lower) && isPlainObject(upper)) {
    return Rec.union(lower, upper, layered);
  }
  return upper;
};

const ownFieldsOf = (layer: object): readonly (readonly [string, unknown])[] =>
  pipe(
    Rec.toEntries<string, unknown>({ ...layer }),
    Arr.filter(([field]) => !Arr.contains(SHARED_FIELDS, field)),
  );

const ownOf = <Rule, Own>(
  layers: readonly LintSettings<Rule, Own>[],
  settings: LintSettings<Rule, Own>,
): Own => {
  const written: Record<string, unknown> = {};
  for (const [field, upper] of pipe(layers, Arr.flatMap(ownFieldsOf))) {
    written[field] = layered(written[field], upper);
  }
  const own = { ...settings, ...written };
  for (const field of SHARED_FIELDS) {
    Reflect.deleteProperty(own, field);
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
    rules: foldRules(
      {},
      pipe(
        layers,
        Arr.map((layer) => layer.rules ?? {}),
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
