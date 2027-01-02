import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { GeneratedHistories, Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Equal, Option, Order, Record as Rec, Tuple, pipe } from "effect";
import { boolean, constantFrom, record, tuple, uniqueArray } from "fast-check";
import type { Arbitrary } from "fast-check";

import { filterRulesOf, misfitsIn, pluginsOf, rawConfigOf, rulesOf } from "./textlint-presets.ts";

type Config = Parameters<typeof rulesOf>[0];

type LoadedRule = Parameters<typeof rulesOf>[1][number];

type Preset = NonNullable<Config["presets"]>[string];

type Filter = NonNullable<Config["filterModules"]>[string];

type Plugin = NonNullable<Config["pluginModules"]>[string];

type Processing = ReturnType<InstanceType<Plugin["Processor"]>["processor"]>;

type Setting = NonNullable<Config["rules"]>[string];

/** @hime5 vpa-textlint.test.textlint-presets.planned-rule */
interface PlannedRule {
  readonly byDefault: string;
  readonly given: string;
}

/** @hime5 vpa-textlint.test.textlint-presets.planned-module */
interface PlannedModule {
  readonly name: string;
  readonly isModule: boolean;
  readonly turned: string;
}

/** @hime5 vpa-textlint.test.textlint-presets.planned-preset */
interface PlannedPreset extends PlannedModule {
  readonly hasStranger: boolean;
  readonly rules: readonly PlannedRule[];
}

/** @hime5 vpa-textlint.test.textlint-presets.planned-modules */
interface PlannedModules {
  readonly isList: boolean;
  readonly modules: readonly PlannedModule[];
}

/** @hime5 vpa-textlint.test.textlint-presets.presets */
type Presets = readonly PlannedPreset[];

/** @hime5 vpa-textlint.test.textlint-presets.runs */
const RUNS = 200;

/** @hime5 vpa-textlint.test.textlint-presets.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-textlint.test.textlint-presets.authority */
const AUTHORITY =
  "libs/vpa-textlint/skills/lint-prose/references/textlint.md, Turn a module on by name";

/** @hime5 vpa-textlint.test.textlint-presets.composed */
const COMPOSED = "composed";

/** @hime5 vpa-textlint.test.textlint-presets.absent */
const ABSENT = "absent";

/** @hime5 vpa-textlint.test.textlint-presets.on */
const ON = "on";

/** @hime5 vpa-textlint.test.textlint-presets.off */
const OFF = "off";

/** @hime5 vpa-textlint.test.textlint-presets.options */
const OPTIONS = "options";

/** @hime5 vpa-textlint.test.textlint-presets.nothing */
const NOTHING = "null";

/** @hime5 vpa-textlint.test.textlint-presets.settings */
const SETTINGS = [ABSENT, ON, OFF, OPTIONS];

/** @hime5 vpa-textlint.test.textlint-presets.usable */
const USABLE = [...SETTINGS, NOTHING];

/** @hime5 vpa-textlint.test.textlint-presets.unusable */
const UNUSABLE: Readonly<Record<string, unknown>> = { "a text": "true", "a number": 1 };

/** @hime5 vpa-textlint.test.textlint-presets.any */
const ANY = [...USABLE, ...Rec.keys(UNUSABLE)];

/** @hime5 vpa-textlint.test.textlint-presets.preset-ids */
const PRESET_IDS: Readonly<Record<string, string>> = {
  "preset-one": "one",
  two: "two",
  "@scope/textlint-rule-preset-three": "@scope/three",
};

/** @hime5 vpa-textlint.test.textlint-presets.given-options */
const GIVEN_OPTIONS = { max: 1 };

/** @hime5 vpa-textlint.test.textlint-presets.settings-given */
const SETTINGS_GIVEN: Readonly<Record<string, Setting>> = {
  [ON]: true,
  [OFF]: false,
  [OPTIONS]: GIVEN_OPTIONS,
};

/** @hime5 vpa-textlint.test.textlint-presets.defaults */
const DEFAULTS: Readonly<Record<string, Setting>> = {
  [ON]: true,
  [OFF]: false,
  [OPTIONS]: { max: 2 },
};

/** @hime5 vpa-textlint.test.textlint-presets.option-values */
const OPTION_VALUES: Readonly<Record<string, unknown>> = {
  ...SETTINGS_GIVEN,
  ...UNUSABLE,
  [NOTHING]: Option.getOrNull(Option.none()),
};

/** @hime5 vpa-textlint.test.textlint-presets.as-the-preset-says */
const AS_THE_PRESET_SAYS: Readonly<Record<string, Setting>> = { [ABSENT]: true, ...DEFAULTS };

/** @hime5 vpa-textlint.test.textlint-presets.runs-as */
const RUNS_AS: Readonly<Record<string, Readonly<Record<string, Setting>>>> = {
  [ABSENT]: AS_THE_PRESET_SAYS,
  [NOTHING]: AS_THE_PRESET_SAYS,
  [ON]: { ...AS_THE_PRESET_SAYS, [OFF]: true },
  [OFF]: {},
  [OPTIONS]: pipe(
    AS_THE_PRESET_SAYS,
    Rec.map((): Setting => GIVEN_OPTIONS),
  ),
};

const quietRule: Extract<LoadedRule["rule"], (...given: never) => unknown> = () => ({});

const quietFilter: Filter = () => ({});

/** @hime5 vpa-textlint.test.textlint-presets.running */
interface Running {
  readonly name: string;
  readonly options: unknown;
  readonly isGivenModule: boolean;
}

const byName = (running: readonly Running[]): readonly Running[] =>
  pipe(
    running,
    Arr.sortWith(({ name }) => name, Order.String),
  );

const runsAs = ({ given, byDefault }: PlannedRule): Setting =>
  pipe(
    Rec.get(RUNS_AS, given),
    Option.flatMap(Rec.get(byDefault)),
    Option.getOrElse(() => false),
  );

const loadedAs = (rule: PlannedRule): Setting => {
  if (rule.given === ON) {
    return runsAs({ ...rule, given: ABSENT });
  }
  return runsAs(rule);
};

const keyed = (rules: readonly PlannedRule[]): readonly (readonly [string, PlannedRule])[] =>
  pipe(
    rules,
    Arr.map((rule, index) => Tuple.make(`r${String(index)}`, rule)),
  );

const valuesOf = <Value>(
  rules: readonly PlannedRule[],
  valueOf: (rule: PlannedRule) => Option.Option<Value>,
): Readonly<Record<string, Value>> =>
  pipe(
    keyed(rules),
    Rec.fromIterableWith(([key, rule]) => Tuple.make(key, valueOf(rule))),
    Rec.getSomes,
  );

const presetOf = ({ rules }: PlannedPreset): Preset => ({
  rules: valuesOf(rules, () => Option.some(quietRule)),
  rulesConfig: valuesOf(rules, ({ byDefault }) => Rec.get(DEFAULTS, byDefault)),
});

const givenTo = ({ turned, hasStranger, rules }: PlannedPreset): Option.Option<Setting> => {
  if (turned !== OPTIONS) {
    return Rec.get(SETTINGS_GIVEN, turned);
  }
  return Option.some({
    ...valuesOf(rules, ({ given }) => Rec.get(OPTION_VALUES, given)),
    ...(hasStranger && { stranger: true }),
  });
};

const configOf = (presets: Presets): Config => ({
  presets: pipe(
    presets,
    Arr.filter(({ isModule }) => isModule),
    Rec.fromIterableWith((preset) => Tuple.make(preset.name, presetOf(preset))),
  ),
  rules: pipe(
    presets,
    Rec.fromIterableWith((preset) => Tuple.make(preset.name, givenTo(preset))),
    Rec.getSomes,
  ),
});

const isTurnedOn = ({ turned }: PlannedModule): boolean => Arr.contains([ON, OPTIONS], turned);

const rulesIn = ({ turned, rules }: PlannedPreset): readonly PlannedRule[] => {
  if (turned === OPTIONS) {
    return rules;
  }
  return pipe(
    rules,
    Arr.map(({ byDefault }) => ({ byDefault, given: ABSENT })),
  );
};

const optionsOf = (rule: PlannedRule): Pick<LoadedRule, "options"> => {
  const options = loadedAs(rule);
  if (options === true) {
    return {};
  }
  return { options };
};

/** @hime5 vpa-textlint.test.textlint-presets.single-rule */
const SINGLE_RULE: LoadedRule = {
  type: "Rule",
  ruleId: "no-todo",
  rule: quietRule,
  options: GIVEN_OPTIONS,
  filePath: "",
  moduleName: "",
  inputModuleName: "no-todo",
};

/** @hime5 vpa-textlint.test.textlint-presets.single-running */
const SINGLE_RUNNING: Running = {
  name: "no-todo",
  options: GIVEN_OPTIONS,
  isGivenModule: true,
};

const loadedOf = (presets: Presets): readonly LoadedRule[] =>
  pipe(
    presets,
    Arr.filter((preset) => isTurnedOn(preset) && !preset.isModule),
    Arr.flatMap((preset) =>
      pipe(
        keyed(rulesIn(preset)),
        Arr.map(([ruleKey, rule]): LoadedRule => ({
          type: "RuleInPreset",
          ruleId: "",
          rule: quietRule,
          ...optionsOf(rule),
          filePath: "",
          moduleName: "",
          ruleKey,
          inputModuleName: preset.name,
        })),
      ),
    ),
    Arr.prepend(SINGLE_RULE),
  );

const expectedRules = (presets: Presets): readonly Running[] =>
  pipe(
    presets,
    Arr.filter(isTurnedOn),
    Arr.flatMap((preset) =>
      pipe(
        keyed(rulesIn(preset)),
        Arr.map(([key, rule]) => ({
          name: `${String(PRESET_IDS[preset.name])}/${key}`,
          options: runsAs(rule),
          isGivenModule: true,
        })),
        Arr.filter(({ options }) => options !== false),
      ),
    ),
    Arr.prepend(SINGLE_RUNNING),
    byName,
  );

const strangersIn = ({ hasStranger }: PlannedPreset): readonly string[] => {
  if (hasStranger) {
    return ["stranger"];
  }
  return [];
};

const sorted = (texts: readonly string[]): readonly string[] =>
  pipe(
    texts,
    Arr.sortWith((text) => text, Order.String),
  );

const expectedMisfits = (presets: Presets): readonly string[] =>
  pipe(
    presets,
    Arr.filter(({ turned }) => turned === OPTIONS),
    Arr.flatMap((preset) =>
      pipe(
        keyed(preset.rules),
        Arr.filter(([, { given }]) => Rec.has(UNUSABLE, given)),
        Arr.map(([key]) => key),
        Arr.appendAll(strangersIn(preset)),
        Arr.map((key) => `rules.${preset.name}.${key}`),
      ),
    ),
    sorted,
  );

const observing =
  <Plan>(read: (plan: Plan) => unknown) =>
  (plan: Plan, observe: (checkpoint: string, value: unknown) => void): Promise<void> =>
    Effect.sync(() => read(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(COMPOSED, value);
        }),
      ),
      Effect.runPromise,
    );

const valueIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.head,
    Option.getOrElse(() => "nothing observed"),
  );

const historiesOf = <Plan>(
  arbitrary: Arbitrary<Plan>,
  cases: Readonly<Record<string, Plan>>,
): GeneratedHistories<Plan> => ({
  arbitrary,
  runs: RUNS,
  fixedSeeds: FIXED_SEEDS,
  states: Rec.keys(cases),
  constructed: pipe(
    Rec.toEntries(cases),
    Arr.map(([name, plan]) => ({ name, enters: [name], build: (): Plan => plan })),
  ),
});

const reachedAmong =
  <Plan>(cases: Readonly<Record<string, Plan>>) =>
  (given: Plan): readonly string[] =>
    pipe(
      cases,
      Rec.filter((plan) => Equal.equals(plan, given)),
      Rec.keys,
    );

/** @hime5 vpa-textlint.test.textlint-presets.setting-arb */
const settingArb = constantFrom(...SETTINGS);

const presetsArb = (settings: readonly string[]): Arbitrary<Presets> => {
  const given = constantFrom(...settings);
  const ruleArb = record({ byDefault: settingArb, given });
  const presetArb = record({
    name: constantFrom(...Rec.keys(PRESET_IDS)),
    isModule: boolean(),
    turned: settingArb,
    hasStranger: boolean(),
    rules: tuple(ruleArb, ruleArb),
  });
  return uniqueArray(presetArb, { selector: ({ name }) => name, maxLength: 3 });
};

const presetWith = (rule: PlannedRule, more: Partial<PlannedPreset> = {}): Presets => [
  {
    name: "two",
    isModule: true,
    turned: OPTIONS,
    hasStranger: false,
    rules: [rule, { byDefault: ON, given: ABSENT }],
    ...more,
  },
];

const eachSetting = (source: string, isModule: boolean): readonly (readonly [string, Presets])[] =>
  Arr.cartesianWith(SETTINGS, SETTINGS, (given, byDefault) =>
    Tuple.make(
      `${source}: ${given} over ${byDefault}`,
      presetWith({ byDefault, given }, { isModule }),
    ),
  );

/** @hime5 vpa-textlint.test.textlint-presets.off-by-default */
const OFF_BY_DEFAULT: PlannedRule = { byDefault: OFF, given: ON };

/** @hime5 vpa-textlint.test.textlint-presets.rule-cases */
const RULE_CASES: Readonly<Record<string, Presets>> = {
  ...Rec.fromEntries(eachSetting("a module", true)),
  ...Rec.fromEntries(eachSetting("a package", false)),
  "a preset turned on as a whole": presetWith(OFF_BY_DEFAULT, { turned: ON }),
  "a preset turned off": presetWith(OFF_BY_DEFAULT, { turned: OFF }),
  "a preset that no rule names": presetWith(OFF_BY_DEFAULT, { turned: ABSENT }),
};

/** @hime5 vpa-textlint.test.textlint-presets.rules-law */
const RULES_LAW = "a rule of a preset runs as the config says, else as its preset says";

oracleProperty({
  id: "vpa-textlint.textlint-presets.rules",
  owns: [
    "src/lint-text/textlint-presets.ts#rulesOf",
    "src/lint-text/textlint-presets.ts#presetRulesOf",
    "src/lint-text/textlint-presets.ts#givenRules",
    "src/lint-text/textlint-presets.ts#loadedRules",
    "src/lint-text/textlint-presets.ts#configured",
    "src/lint-text/textlint-presets.ts#turnedOn",
    "src/lint-text/textlint-presets.ts#ownOptionsOf",
    "src/lint-text/textlint-presets.ts#isInPreset",
    "src/lint-text/textlint-presets.ts#isOn",
    "src/lint-text/textlint-presets.ts#isRuleOptions",
  ],
  law: {
    statement:
      "A rule of a preset that is turned on runs with the options that the config gives it. Without them it runs as its preset says, and true turns on a rule that its preset has off. It does not matter whether the preset is a module or a package.",
    authority: AUTHORITY,
    limits: "At most three presets of two rules, and one rule outside of a preset.",
  },
  histories: historiesOf(presetsArb(USABLE), RULE_CASES),
  reached: reachedAmong(RULE_CASES),
  model: expectedRules,
  driver: observing((presets: Presets) =>
    pipe(
      rulesOf(configOf(presets), loadedOf(presets)),
      Arr.map(({ ruleId, rule, options }) => ({
        name: ruleId,
        options,
        isGivenModule: rule === quietRule,
      })),
      byName,
    ),
  ),
  check: (_presets, observations, expected) =>
    differs(COMPOSED, RULES_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "leaves a rule off that the config turns on",
      law: RULES_LAW,
      history: { constructed: "a module: on over off" },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: COMPOSED,
          value: [SINGLE_RUNNING, { name: "two/r1", options: true, isGivenModule: true }],
        },
      ],
    },
  ],
});

/** @hime5 vpa-textlint.test.textlint-presets.misfit-cases */
const MISFIT_CASES: Readonly<Record<string, Presets>> = {
  "a rule that the preset does not have": presetWith(OFF_BY_DEFAULT, { hasStranger: true }),
  "a text in place of options": presetWith({ byDefault: ON, given: "a text" }),
  "a number in place of options": presetWith({ byDefault: ON, given: "a number" }),
  "only rules and settings that fit": presetWith(OFF_BY_DEFAULT),
};

/** @hime5 vpa-textlint.test.textlint-presets.misfits-law */
const MISFITS_LAW = "everything under a preset that cannot take effect is named";

oracleProperty({
  id: "vpa-textlint.textlint-presets.misfits",
  owns: ["src/lint-text/textlint-presets.ts#misfitsIn"],
  law: {
    statement:
      "Under the name of a preset, each rule that the preset does not have and each value that is neither a boolean nor options is named with its path.",
    authority: AUTHORITY,
    limits: "At most three presets of two rules.",
  },
  histories: historiesOf(presetsArb(ANY), MISFIT_CASES),
  reached: reachedAmong(MISFIT_CASES),
  model: expectedMisfits,
  driver: observing((presets: Presets) => sorted(misfitsIn(configOf(presets), loadedOf(presets)))),
  check: (_presets, observations, expected) =>
    differs(COMPOSED, MISFITS_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "keeps silent about a misspelt rule",
      law: MISFITS_LAW,
      history: { constructed: "a rule that the preset does not have" },
      corrupt: (): readonly Observation[] => [{ checkpoint: COMPOSED, value: [] }],
    },
  ],
});

/** @hime5 vpa-textlint.test.textlint-presets.text-start */
const TEXT_START = { line: 1, column: 0 };

/** @hime5 vpa-textlint.test.textlint-presets.no-text */
const NO_TEXT: Processing = {
  preProcess: () => ({
    type: "Document",
    raw: "",
    range: [TEXT_START.column, TEXT_START.column],
    loc: { start: TEXT_START, end: TEXT_START },
    children: [],
  }),
  postProcess: (messages) => ({ messages, filePath: "" }),
};

class Blank {
  private readonly extensions = [".md"];

  private readonly processing = NO_TEXT;

  public availableExtensions(): string[] {
    return [...this.extensions];
  }

  public processor(): Processing {
    return this.processing;
  }
}

/** @hime5 vpa-textlint.test.textlint-presets.blank-plugin */
const BLANK_PLUGIN: Plugin = { Processor: Blank };

const settingsOf = (modules: readonly PlannedModule[]): Readonly<Record<string, Setting>> =>
  pipe(
    modules,
    Rec.fromIterableWith(({ name, turned }) => Tuple.make(name, Rec.get(SETTINGS_GIVEN, turned))),
    Rec.getSomes,
  );

const registered = <Module>(
  modules: readonly PlannedModule[],
  module: Module,
): Readonly<Record<string, Module>> =>
  pipe(
    modules,
    Arr.filter(({ isModule }) => isModule),
    Rec.fromIterableWith(({ name }) => Tuple.make(name, module)),
  );

const pluginsIn = ({ isList, modules }: PlannedModules): readonly PlannedModule[] => {
  if (!isList) {
    return modules;
  }
  return pipe(
    modules,
    Arr.filter(({ turned }) => turned !== ABSENT),
    Arr.map(({ name, isModule }) => ({ name, isModule, turned: ON })),
  );
};

const pluginsGiven = (plan: PlannedModules): NonNullable<Config["plugins"]> => {
  const settings = settingsOf(pluginsIn(plan));
  if (plan.isList) {
    return Rec.keys(settings);
  }
  return settings;
};

const registering = (plan: PlannedModules): Config => ({
  rules: settingsOf(plan.modules),
  presets: registered(plan.modules, { rules: {}, rulesConfig: {} }),
  filters: settingsOf(plan.modules),
  filterModules: registered(plan.modules, quietFilter),
  plugins: pluginsGiven(plan),
  pluginModules: registered(plan.modules, BLANK_PLUGIN),
});

const packagesIn = (modules: readonly PlannedModule[]): Readonly<Record<string, Setting>> =>
  settingsOf(
    pipe(
      modules,
      Arr.filter(({ isModule }) => !isModule),
    ),
  );

const running = (modules: readonly PlannedModule[]): readonly Running[] =>
  pipe(
    modules,
    Arr.filter(isTurnedOn),
    Arr.map(({ name, turned }) => ({
      name,
      options: SETTINGS_GIVEN[turned],
      isGivenModule: true,
    })),
    byName,
  );

const expectedModules = (plan: PlannedModules): unknown => ({
  filters: running(plan.modules),
  plugins: running(
    pipe(
      pluginsIn(plan),
      Arr.filter(({ isModule }) => isModule),
    ),
  ),
  left: {
    rules: packagesIn(plan.modules),
    filters: packagesIn(plan.modules),
    plugins: packagesIn(pluginsIn(plan)),
  },
});

const composedModules = (plan: PlannedModules): unknown => {
  const config = registering(plan);
  const loaded = pipe(
    Rec.toEntries(packagesIn(plan.modules)),
    Arr.map(([ruleId, options]) => ({ ruleId, rule: quietFilter, options })),
  );
  return {
    filters: pipe(
      filterRulesOf(config, loaded),
      Arr.map(({ ruleId, rule, options }) => ({
        name: ruleId,
        options,
        isGivenModule: rule === quietFilter,
      })),
      byName,
    ),
    plugins: pipe(
      pluginsOf(config),
      Arr.map(({ pluginId, plugin, options }) => ({
        name: pluginId,
        options,
        isGivenModule: plugin === BLANK_PLUGIN,
      })),
      byName,
    ),
    left: rawConfigOf(config),
  };
};

/** @hime5 vpa-textlint.test.textlint-presets.module-arb */
const moduleArb = record({
  name: constantFrom("alpha", "beta", "gamma"),
  isModule: boolean(),
  turned: settingArb,
});

/** @hime5 vpa-textlint.test.textlint-presets.modules-arb */
const modulesArb = record({
  isList: boolean(),
  modules: uniqueArray(moduleArb, { selector: ({ name }) => name, maxLength: 3 }),
});

const moduleTurned = (turned: string, isModule = true, isList = false): PlannedModules => ({
  isList,
  modules: [{ name: "alpha", isModule, turned }],
});

/** @hime5 vpa-textlint.test.textlint-presets.module-cases */
const MODULE_CASES: Readonly<Record<string, PlannedModules>> = {
  "a module that is only registered": moduleTurned(ABSENT),
  "a module turned on": moduleTurned(ON),
  "a module with options": moduleTurned(OPTIONS),
  "a module turned off": moduleTurned(OFF),
  "a package turned on": moduleTurned(ON, false),
  "a package turned off": moduleTurned(OFF, false),
  "a module in a list of plugins": moduleTurned(ON, true, true),
  "a package in a list of plugins": moduleTurned(ON, false, true),
};

/** @hime5 vpa-textlint.test.textlint-presets.modules-law */
const MODULES_LAW = "a module runs when its name is turned on, and only packages are left to load";

oracleProperty({
  id: "vpa-textlint.textlint-presets.modules",
  owns: [
    "src/lint-text/textlint-presets.ts#filterRulesOf",
    "src/lint-text/textlint-presets.ts#pluginsOf",
    "src/lint-text/textlint-presets.ts#rawConfigOf",
    "src/lint-text/textlint-presets.ts#unregistered",
    "src/lint-text/textlint-presets.ts#pluginSettingsOf",
    "src/settings.ts#isNames",
  ],
  law: {
    statement:
      "A filter or a plugin given as a module runs exactly when its name is turned on, with the options written there. textlint loads a package for each name without a module, and for no other name.",
    authority: AUTHORITY,
    limits: "At most three names, each used for a rule, a filter and a plugin.",
  },
  histories: historiesOf(modulesArb, MODULE_CASES),
  reached: reachedAmong(MODULE_CASES),
  model: expectedModules,
  driver: observing(composedModules),
  check: (_plan, observations, expected) =>
    differs(COMPOSED, MODULES_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "runs a module that is only registered",
      law: MODULES_LAW,
      history: { constructed: "a module that is only registered" },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: COMPOSED,
          value: {
            filters: [{ name: "alpha", options: true, isGivenModule: true }],
            plugins: [],
            left: { rules: {}, filters: {}, plugins: {} },
          },
        },
      ],
    },
  ],
});
