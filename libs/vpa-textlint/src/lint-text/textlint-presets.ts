import type { TextlintConfigRule, TextlintRcConfig } from "@textlint/config-loader";
import type {
  TextlintKernelFilterRule,
  TextlintKernelPlugin,
  TextlintKernelRule,
} from "@textlint/kernel";
import { normalizeTextlintPresetSubRuleKey } from "@textlint/utils";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import { isNames, isSwitch } from "#/settings.ts";
import type { PassSettings, Switches, TextlintRuleOptions } from "#/settings.ts";

type PluginSettings = NonNullable<PassSettings["plugins"]>;

type RuleInPreset = Extract<TextlintConfigRule, { readonly type: "RuleInPreset" }>;

/** @hime5 vpa-textlint.textlint-presets.preset-rule */
interface PresetRule {
  readonly preset: string;
  readonly key: string;
  readonly rule: TextlintKernelRule["rule"];
  readonly byDefault: TextlintRuleOptions;
}

const isOn = ({ options }: { readonly options?: TextlintRuleOptions }): boolean =>
  options !== false;

const isInPreset = (rule: TextlintConfigRule): rule is RuleInPreset => rule.type === "RuleInPreset";

const isRuleOptions: Predicate.Refinement<unknown, TextlintRuleOptions> = Predicate.or(
  Predicate.isBoolean,
  Predicate.isObjectOrArray,
);

const givenRules = ({ presets = {}, rules = {} }: PassSettings): readonly PresetRule[] =>
  pipe(
    Rec.toEntries(presets),
    Arr.filter(([preset]) => Boolean(rules[preset])),
    Arr.flatMap(([preset, { rules: inside, rulesConfig }]) =>
      pipe(
        Rec.toEntries(inside),
        Arr.map(([key, rule]) => ({ preset, key, rule, byDefault: rulesConfig[key] ?? true })),
      ),
    ),
  );

const loadedRules = (rules: readonly TextlintConfigRule[]): readonly PresetRule[] =>
  pipe(
    rules,
    Arr.filter(isInPreset),
    Arr.map(({ inputModuleName: preset, ruleKey: key, rule, options: byDefault = true }) => ({
      preset,
      key,
      rule,
      byDefault,
    })),
  );

const presetRulesOf = (
  config: PassSettings,
  loaded: readonly TextlintConfigRule[],
): readonly PresetRule[] => [...loadedRules(loaded), ...givenRules(config)];

const ownOptionsOf = (rules: Switches, preset: string): Readonly<Record<string, unknown>> =>
  pipe(
    Rec.get(rules, preset),
    Option.filter(Predicate.isReadonlyObject),
    Option.getOrElse(() => ({})),
  );

const turnedOn = (
  given: TextlintRuleOptions,
  byDefault: TextlintRuleOptions,
): TextlintRuleOptions => {
  if (given === true && byDefault !== false) {
    return byDefault;
  }
  return given;
};

const configured =
  (rules: Switches) =>
  ({ preset, key, rule, byDefault }: PresetRule): TextlintKernelRule => ({
    ruleId: normalizeTextlintPresetSubRuleKey({ preset, rule: key }),
    rule,
    options: pipe(
      ownOptionsOf(rules, preset),
      Rec.get(key),
      Option.filter(isRuleOptions),
      Option.map((given) => turnedOn(given, byDefault)),
      Option.getOrElse(() => byDefault),
    ),
  });

/** @internal */
export const rulesOf = (
  config: PassSettings,
  loaded: readonly TextlintConfigRule[],
): readonly TextlintKernelRule[] => {
  const single = pipe(
    loaded,
    Arr.filter((rule) => !isInPreset(rule)),
  );
  const inPresets = pipe(presetRulesOf(config, loaded), Arr.map(configured(config.rules ?? {})));
  return pipe([...single, ...inPresets], Arr.filter(isOn));
};

/** @internal */
export const misfitsIn = (
  config: PassSettings,
  loaded: readonly TextlintConfigRule[],
): readonly string[] =>
  pipe(
    presetRulesOf(config, loaded),
    Arr.groupBy(({ preset }) => preset),
    Rec.toEntries,
    Arr.flatMap(([preset, inside]) =>
      pipe(
        Rec.toEntries(ownOptionsOf(config.rules ?? {}, preset)),
        Arr.filter(
          ([key, options]) =>
            (Predicate.isNotNullish(options) && !isSwitch(options)) ||
            !pipe(
              inside,
              Arr.some((rule) => rule.key === key),
            ),
        ),
        Arr.map(([key]) => `rules.${preset}.${key}`),
      ),
    ),
  );

/** @internal */
export const filterRulesOf = (
  { filters = {}, filterModules = {} }: PassSettings,
  loaded: readonly TextlintKernelFilterRule[],
): readonly TextlintKernelFilterRule[] =>
  pipe(
    Rec.toEntries(filterModules),
    Arr.map(([ruleId, rule]) => ({
      ruleId,
      rule,
      options: pipe(
        Rec.get(filters, ruleId),
        Option.filter(isRuleOptions),
        Option.getOrElse(() => false),
      ),
    })),
    Arr.prependAll(loaded),
    Arr.filter(isOn),
  );

const pluginSettingsOf = (plugins: PluginSettings): Switches => {
  if (isNames(plugins)) {
    return Rec.fromIterableWith(plugins, (name): readonly [string, boolean] => [name, true]);
  }
  return plugins;
};

/** @internal */
export const pluginsOf = ({
  plugins = {},
  pluginModules = {},
}: PassSettings): readonly TextlintKernelPlugin[] => {
  const settings = pluginSettingsOf(plugins);
  return pipe(
    Rec.toEntries(pluginModules),
    Arr.map(([pluginId, plugin]) => ({
      pluginId,
      plugin,
      options: pipe(
        Rec.get(settings, pluginId),
        Option.filter(isRuleOptions),
        Option.getOrElse(() => false),
      ),
    })),
    Arr.filter(isOn),
  );
};

const unregistered = (
  settings: Switches,
  modules: Readonly<Record<string, unknown>> = {},
): Switches =>
  pipe(
    settings,
    Rec.filter((_options, name) => !Rec.has(modules, name)),
  );

/** @internal */
export const rawConfigOf = ({
  rules = {},
  filters = {},
  plugins = {},
  presets,
  filterModules,
  pluginModules,
}: PassSettings): TextlintRcConfig => ({
  rules: unregistered(rules, presets),
  filters: unregistered(filters, filterModules),
  plugins: unregistered(pluginSettingsOf(plugins), pluginModules),
});
