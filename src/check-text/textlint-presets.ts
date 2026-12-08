import type { TextlintRcConfig } from "@textlint/config-loader";
import type {
  TextlintKernelFilterRule,
  TextlintKernelPlugin,
  TextlintKernelRule,
} from "@textlint/kernel";
import { normalizeTextlintPresetSubRuleKey } from "@textlint/utils";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import type { TextlintConfig } from "#/config/index.ts";

/**
 * Empty settings used for a preset that is turned on with true instead of an object of per-rule
 * settings.
 * @hime5 vite-plus-adopt.textlint-presets.no-options
 */
const NO_OPTIONS: Readonly<Record<string, unknown>> = {};

/**
 * Tells whether a configured value is a valid textlint setting, either an on/off switch or an
 * options object.
 */
const isRuleOptions = Predicate.or(Predicate.isBoolean, Predicate.isReadonlyObject);

/**
 * Expands every enabled textlint preset into its rules, with the user's per-rule settings over the
 * preset defaults and disabled rules dropped.
 * @internal
 */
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

/**
 * Configuration to read filter rules from, plus a wrapper applied to the comment directive filter.
 */
export interface FilterInput {
  readonly config: TextlintConfig;
  readonly wrap: (rule: TextlintKernelFilterRule["rule"]) => TextlintKernelFilterRule["rule"];
}

/**
 * Filter that honors comments switching textlint off for a range, wrapped so that switches hiding
 * nothing can be reported.
 * @hime5 vite-plus-adopt.textlint-presets.directive-filter
 */
const DIRECTIVE_FILTER = "comments";

/**
 * Turns the enabled filter modules into kernel filter rules, wrapping the comment directive filter.
 * @internal
 */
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

/**
 * Plugin configuration as written, either a list of enabled names or a record of per-plugin
 * settings.
 */
type PluginSettings = Readonly<NonNullable<TextlintConfig["plugins"]>>;

/** Plugin configuration written as a record from plugin name to its settings. */
type PluginRecord = Exclude<PluginSettings, readonly string[]>;

/** Tells whether plugin configuration is written as a plain list of enabled names. */
const isNames = (plugins: PluginSettings): plugins is readonly string[] => Arr.isArray(plugins);

/** Normalizes plugin configuration into a record, treating each listed name as enabled. */
const pluginSettingsOf = (plugins: PluginSettings): Readonly<Record<string, unknown>> => {
  if (isNames(plugins)) {
    return Rec.fromIterableWith(plugins, (name): readonly [string, boolean] => [name, true]);
  }
  return plugins;
};

/**
 * Turns the enabled, already loaded plugin modules into kernel plugins with their options.
 * @internal
 */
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

/**
 * Drops plugins that are given as loaded modules, so the raw config lists only those textlint must
 * still resolve by name.
 */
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

/**
 * Builds the textlintrc-shaped config that textlint loads itself, leaving out presets, filters and
 * plugins already supplied as modules along with fields only this tool reads.
 * @internal
 */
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
