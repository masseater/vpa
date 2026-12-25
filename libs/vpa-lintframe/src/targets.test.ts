import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { fold } from "./fold.ts";
import { grouped } from "./group.ts";
import type { NativeRule } from "./native-rule.ts";
import type { LintSettings, NativePlugin, Plugin, RuleEntry, RuleMeta } from "./settings.ts";
import { plannedAmong } from "./targets.ts";

/** @hime5 vpa-lintframe.test.targets.own */
interface Own {
  readonly marker?: string;
}

/** @hime5 vpa-lintframe.test.targets.settings */
type Settings = LintSettings<RuleMeta, Own>;

type Active = ReturnType<typeof grouped<RuleMeta | NativeRule>>[number]["rules"][number];

/** @hime5 vpa-lintframe.test.targets.name */
type Name = "one" | "two";

/** @hime5 vpa-lintframe.test.targets.entries */
type Entries = Readonly<Record<Name, string>>;

/** @hime5 vpa-lintframe.test.targets.override */
interface Override extends Entries {
  readonly files: string;
}

/** @hime5 vpa-lintframe.test.targets.layer */
interface Layer extends Entries {
  readonly overrides: readonly Override[];
  readonly ignores: string;
  readonly marker: string;
  readonly plugin: string;
}

/** @hime5 vpa-lintframe.test.targets.plan */
interface Plan {
  readonly files: string;
  readonly isNested: boolean;
  readonly base: Layer;
  readonly preset: Layer;
  readonly own: Layer;
}

/** @hime5 vpa-lintframe.test.targets.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.targets.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.targets.most-overrides */
const MOST_OVERRIDES = 2;

/** @hime5 vpa-lintframe.test.targets.law */
const LAW = "each file is linted once, with the rules the settings leave on for it";

/** @hime5 vpa-lintframe.test.targets.groups */
const GROUPS = "groups";

/** @hime5 vpa-lintframe.test.targets.own-law */
const OWN_LAW = "the own fields of the upper layer win, and the frame keeps its fields out of them";

/** @hime5 vpa-lintframe.test.targets.own-fields */
const OWN = "own";

/** @hime5 vpa-lintframe.test.targets.names */
const NAMES: readonly Name[] = ["one", "two"];

/** @hime5 vpa-lintframe.test.targets.listed */
const LISTED = ["docs/a.md", "docs/b.ts", "src/c.md", "src/d.ts", "e.md", "f.ts"];

/** @hime5 vpa-lintframe.test.targets.globs */
const GLOBS: Readonly<Record<string, (path: string) => boolean>> = {
  "docs/**": Str.startsWith("docs/"),
  "src/**": Str.startsWith("src/"),
  "**/*.md": Str.endsWith(".md"),
  "**": () => true,
  "none/**": () => false,
};

/** @hime5 vpa-lintframe.test.targets.absent */
const ABSENT = "absent";

/** @hime5 vpa-lintframe.test.targets.options */
const OPTIONS = ["few", "many"];

/** @hime5 vpa-lintframe.test.targets.words */
const WORDS = ["left", "right"];

/** @hime5 vpa-lintframe.test.targets.no-options */
const NO_OPTIONS = "no options";

/** @hime5 vpa-lintframe.test.targets.entry-arb */
const entryArb = constantFrom(ABSENT, "off", "error", ...OPTIONS);

/** @hime5 vpa-lintframe.test.targets.glob-arb */
const globArb = constantFrom(...Rec.keys(GLOBS));

/** @hime5 vpa-lintframe.test.targets.override-arb */
const overrideArb = record({ files: globArb, one: entryArb, two: entryArb });

/** @hime5 vpa-lintframe.test.targets.word-arb */
const wordArb = constantFrom(ABSENT, ...WORDS);

/** @hime5 vpa-lintframe.test.targets.layer-arb */
const layerArb = record({
  one: entryArb,
  two: entryArb,
  overrides: array(overrideArb, { maxLength: MOST_OVERRIDES }),
  ignores: globArb,
  marker: wordArb,
  plugin: wordArb,
});

/** @hime5 vpa-lintframe.test.targets.plan-arb */
const planArb = record({
  files: globArb,
  isNested: boolean(),
  base: layerArb,
  preset: layerArb,
  own: layerArb,
});

const covers = (glob: string, path: string): boolean =>
  pipe(
    Rec.get(GLOBS, glob),
    Option.exists((isCovered) => isCovered(path)),
  );

const entryOf = (written: string): Option.Option<RuleEntry> => {
  if (written === "off" || written === "error") {
    return Option.some(written);
  }
  return pipe(
    Option.liftPredicate(written, (given) => Arr.contains(OPTIONS, given)),
    Option.map((max) => ["error", { max }]),
  );
};

const rulesOf = ({ one, two }: Entries): Readonly<Record<string, RuleEntry>> =>
  Rec.getSomes({ "notes/one": entryOf(one), "notes/two": entryOf(two) });

const pluginOf = (description: string): Plugin<RuleMeta> => {
  const rule = { meta: { description } };
  return { rules: { one: rule, two: rule } };
};

const writtenWord = (word: string): Option.Option<string> =>
  Option.liftPredicate(word, (given) => given !== ABSENT);

const settingsOf = (layer: Layer, below: readonly Settings[]): Settings => ({
  ...Rec.getSomes({ marker: writtenWord(layer.marker) }),
  extends: below,
  plugins: Rec.getSomes({ notes: pipe(writtenWord(layer.plugin), Option.map(pluginOf)) }),
  rules: rulesOf(layer),
  overrides: pipe(
    layer.overrides,
    Arr.map((override) => ({ files: [override.files], rules: rulesOf(override) })),
  ),
  ignores: [layer.ignores],
});

const composed = ({ base, preset, own, isNested }: Plan): Settings => {
  const lowest = settingsOf(base, []);
  if (isNested) {
    return settingsOf(own, [settingsOf(preset, [lowest])]);
  }
  return settingsOf(own, [lowest, settingsOf(preset, [])]);
};

const layersOf = ({ base, preset, own }: Plan): readonly Layer[] => [base, preset, own];

const lastWord = (plan: Plan, field: "marker" | "plugin"): Option.Option<string> =>
  pipe(
    layersOf(plan),
    Arr.map((layer) => layer[field]),
    Arr.findLast((word) => word !== ABSENT),
  );

const writtenFor =
  (plan: Plan, path: string) =>
  (name: Name): readonly string[] => {
    const layers = layersOf(plan);
    const covering = pipe(
      layers,
      Arr.flatMap(({ overrides }) => overrides),
      Arr.filter(({ files }) => covers(files, path)),
    );
    return pipe(
      [...layers, ...covering],
      Arr.map((entries: Entries) => entries[name]),
      Arr.filter((entry) => entry !== ABSENT),
    );
  };

const rulesFor = (plan: Plan, path: string): readonly string[] => {
  const plugin = Option.toArray(lastWord(plan, "plugin"));
  return pipe(
    NAMES,
    Arr.map((name) => ({ name, written: writtenFor(plan, path)(name) })),
    Arr.filter(({ written }) => Option.exists(Arr.last(written), (last) => last !== "off")),
    Arr.flatMap(({ name, written }) => {
      const options = pipe(
        written,
        Arr.findLast((entry) => Arr.contains(OPTIONS, entry)),
        Option.getOrElse(() => NO_OPTIONS),
      );
      return pipe(
        plugin,
        Arr.map((word) => `notes/${name} of ${word} with ${options}`),
      );
    }),
  );
};

const isChecked = (plan: Plan, path: string): boolean => {
  const isIgnored = pipe(
    layersOf(plan),
    Arr.some(({ ignores }) => covers(ignores, path)),
  );
  return covers(plan.files, path) && !isIgnored;
};

const optionsText = (options: Readonly<Record<string, unknown>>): string =>
  pipe(
    Rec.get(options, "max"),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => NO_OPTIONS),
  );

const isScripted = (plugin: Plugin<RuleMeta> | NativePlugin): plugin is Plugin<RuleMeta> =>
  Predicate.hasProperty(plugin, "rules");

const groupsOf = (plan: Plan): ReturnType<typeof grouped<RuleMeta | NativeRule>> => {
  const folded = fold(composed(plan));
  const prepared = { folded, plugins: pipe(folded.plugins, Rec.filter(isScripted)) };
  return grouped(plannedAmong({ files: [plan.files], prepared })(LISTED));
};

const ruleText = ({ id, options, rule }: Active): string =>
  `${id} of ${rule.meta.description} with ${optionsText(options)}`;

const lintedFrom = (plan: Plan): readonly unknown[] => {
  const groups = groupsOf(plan);
  return pipe(
    LISTED,
    Arr.map((path) =>
      pipe(
        groups,
        Arr.filter(({ files }) => Arr.contains(files, path)),
        Arr.map(({ rules }) => pipe(rules, Arr.map(ruleText))),
      ),
    ),
  );
};

/** @hime5 vpa-lintframe.test.targets.driver */
type Driver = (plan: Plan, observe: (checkpoint: string, value: unknown) => void) => Promise<void>;

const observed =
  (checkpoint: string, read: (plan: Plan) => unknown): Driver =>
  (plan, observe) =>
    Effect.sync(() => read(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(checkpoint, value);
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

const stackedText = ([base, preset, own]: readonly [string, string, string]): string =>
  `${base} below ${preset} below ${own}`;

const stackOf = ({ base, preset, own }: Plan): string =>
  stackedText([base.one, preset.one, own.one]);

/** @hime5 vpa-lintframe.test.targets.states */
const STATES: readonly (readonly [string, string, string])[] = [
  ["few", "off", "error"],
  ["few", "error", "many"],
  ["many", "error", ABSENT],
  ["error", "few", "off"],
];

oracleProperty({
  id: "vpa-lintframe.targets.groups",
  owns: [
    "src/targets.ts#plannedAmong",
    "src/active.ts#activeRules",
    "src/fold.ts#fold",
    "src/fold.ts#foldRules",
    "src/group.ts#grouped",
  ],
  law: {
    statement:
      "Every listed file that the linter selects and no layer ignores is in exactly one group. The group holds the rules whose last entry, among the layers from the lowest up and then the overrides that cover the file, is not off, with the options written last, which an entry without options keeps. A file without such a rule is in no group.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings and Files and scope",
    limits:
      "Three layers, nested or side by side, two rules, at most two overrides a layer, and globs that select a directory, an extension, everything or nothing.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: pipe(STATES, Arr.map(stackedText)),
    constructed: pipe(
      STATES,
      Arr.map(([base, preset, own]) => ({
        name: `${base}, ${preset}, ${own}`,
        enters: [stackedText([base, preset, own])],
        build: (generated: Plan): Plan => ({
          ...generated,
          files: "**",
          base: { ...generated.base, one: base, ignores: "none/**" },
          preset: { ...generated.preset, one: preset, ignores: "none/**" },
          own: { ...generated.own, one: own, ignores: "none/**" },
        }),
      })),
    ),
  },
  reached: (plan) =>
    pipe(
      STATES,
      Arr.map(stackedText),
      Arr.filter((state) => state === stackOf(plan)),
    ),
  model: (plan) =>
    pipe(
      LISTED,
      Arr.map((path) => {
        const rules = rulesFor(plan, path);
        const isLinted = isChecked(plan, path) && Arr.isReadonlyArrayNonEmpty(rules);
        return pipe(
          Option.liftPredicate(rules, () => isLinted),
          Option.toArray,
        );
      }),
    ),
  driver: observed(GROUPS, lintedFrom),
  check: (_plan, observations, expected) =>
    differs(GROUPS, LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "loses a file",
      law: LAW,
      history: { constructed: "few, off, error" },
      corrupt: (): readonly Observation[] => [{ checkpoint: GROUPS, value: [] }],
    },
  ],
});

oracleProperty({
  id: "vpa-lintframe.targets.own-fields",
  owns: ["src/fold.ts#fold"],
  law: {
    statement:
      "The settings that a linter receives hold each of its own fields as the uppermost layer that writes it wrote it, and none of the fields that the frame reads itself.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings",
    limits: "Three layers, nested or side by side, and one own field.",
  },
  histories: { arbitrary: planArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => Rec.getSomes({ marker: lastWord(plan, "marker") }),
  driver: observed(OWN, (plan) => ({ ...fold(composed(plan)).own })),
  check: (_plan, observations, expected) =>
    differs(OWN, OWN_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "passes the fields of the frame on",
      law: OWN_LAW,
      driver: observed(OWN, (plan) => ({ ...composed(plan) })),
    },
  ],
});
