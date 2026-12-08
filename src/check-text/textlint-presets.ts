import type { TextlintRcConfig } from "@textlint/config-loader";
import type {
  TextlintKernelFilterRule,
  TextlintKernelPlugin,
  TextlintKernelRule,
} from "@textlint/kernel";
import { normalizeTextlintPresetSubRuleKey } from "@textlint/utils";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import type { TextlintConfig } from "#/config/index.ts";

/** @hime5 vite-plus-adopt.textlint-presets.no-options Empty settings used for a preset that is turned on with true instead of an object of per-rule settings. */
const NO_OPTIONS: Readonly<Record<string, unknown>> = {};

const isRuleOptions = Predicate.or(Predicate.isBoolean, Predicate.isReadonlyObject);

/** @internal */
export const presetRulesOf = (config: TextlintConfig): TextlintKernelRule[] => {
  const settings = config.rules ?? {};
  return pipe(
    Rec.toEntries(config.presets ?? {}),
    Arr.filter(([name]) => Boolean(settings[name])),
    Arr.flatMap(([name, preset]) => {
      const userOptions = pipe(
        Option.liftPredicate(settings[name], Predicate.isReadonlyObject),
        Option.getOrElse(() => NO_OPTIONS),
      );
      return pipe(
        Rec.toEntries(preset.rules),
        Arr.map(([key, rule]) => ({
          ruleId: normalizeTextlintPresetSubRuleKey({ preset: name, rule: key }),
          rule,
          options: pipe(
            Rec.get(userOptions, key),
            Option.filter((value) => value !== true),
            Option.filter(isRuleOptions),
            Option.getOrElse(() => preset.rulesConfig[key] ?? true),
          ),
        })),
        Arr.filter(({ options }) => options !== false),
      );
    }),
  );
};

export interface FilterInput {
  readonly config: TextlintConfig;
  readonly wrap: (rule: TextlintKernelFilterRule["rule"]) => TextlintKernelFilterRule["rule"];
}

/** @hime5 vite-plus-adopt.textlint-presets.directive-filter Filter that honors comments switching textlint off for a range, wrapped so that switches hiding nothing can be reported. */
const DIRECTIVE_FILTER = "comments";

/** @internal */
export const filterRulesOf = ({ config, wrap }: FilterInput): TextlintKernelFilterRule[] => {
  const settings = config.filters ?? {};
  return pipe(
    Rec.toEntries(config.filterModules ?? {}),
    Arr.filter(([name]) => Boolean(settings[name])),
    Arr.map(([name, rule]) => ({
      ruleId: name,
      rule: pipe(
        Option.liftPredicate(rule, () => name === DIRECTIVE_FILTER),
        Option.match({ onNone: () => rule, onSome: wrap }),
      ),
      options: pipe(
        Rec.get(settings, name),
        Option.filter(isRuleOptions),
        Option.getOrElse(() => true),
      ),
    })),
  );
};

type PluginSettings = Readonly<NonNullable<TextlintConfig["plugins"]>>;

type PluginRecord = Exclude<PluginSettings, readonly string[]>;

const isNames = (plugins: PluginSettings): plugins is readonly string[] => Arr.isArray(plugins);

const pluginSettingsOf = (plugins: PluginSettings): Readonly<Record<string, unknown>> => {
  if (isNames(plugins)) {
    return Rec.fromIterableWith(plugins, (name): readonly [string, boolean] => [name, true]);
  }
  return plugins;
};

/** @internal */
export const pluginsOf = (config: TextlintConfig): TextlintKernelPlugin[] => {
  const settings = pluginSettingsOf(config.plugins ?? {});
  return pipe(
    Rec.toEntries(config.pluginModules ?? {}),
    Arr.flatMap(([name, plugin]) =>
      pipe(
        Rec.get(settings, name),
        Option.filter(Boolean),
        Option.map((setting) => ({
          pluginId: name,
          plugin,
          options: pipe(
            Option.liftPredicate(setting, Predicate.isReadonlyObject),
            Option.getOrElse(() => true),
          ),
        })),
        Option.toArray,
      ),
    ),
  );
};

const withoutModules = (
  plugins: PluginSettings,
  modules: NonNullable<TextlintConfig["pluginModules"]>,
): string[] | PluginRecord => {
  const isModule = (name: string): boolean => Rec.has(modules, name);
  if (isNames(plugins)) {
    return pipe(
      plugins,
      Arr.filter((name) => !isModule(name)),
    );
  }
  return pipe(
    plugins,
    Rec.filter((_setting, name) => !isModule(name)),
  );
};

/** @internal */
export const rawConfigOf = (config: TextlintConfig): TextlintRcConfig => {
  const {
    ignores: _ignores,
    presets = {},
    filterModules = {},
    pluginModules = {},
    reportUnusedDirectives: _report,
    sources: _sources,
    ...rawConfig
  } = config;
  return {
    ...rawConfig,
    rules: pipe(
      rawConfig.rules ?? {},
      Rec.filter((_setting, name) => !Rec.has(presets, name)),
    ),
    filters: pipe(
      rawConfig.filters ?? {},
      Rec.filter((_setting, name) => !Rec.has(filterModules, name)),
    ),
    plugins: withoutModules(rawConfig.plugins ?? {}, pluginModules),
  };
};
