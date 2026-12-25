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

/** @hime5 vpa-lintframe.test.targets.own-value */
type OwnValue = string | readonly string[] | { readonly [key: string]: OwnValue };

/** @hime5 vpa-lintframe.test.targets.own */
interface Own {
  readonly marker?: OwnValue;
  readonly tools?: OwnValue;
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
  readonly plugin: string;
}

/** @hime5 vpa-lintframe.test.targets.own-plan */
interface OwnPlan {
  readonly isNested: boolean;
  readonly base: string;
  readonly preset: string;
  readonly own: string;
}

/** @hime5 vpa-lintframe.test.targets.written */
interface Written {
  readonly place: string;
  readonly value: unknown;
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
const OWN_LAW =
  "the upper layer wins key by key in the own fields, and the frame keeps its fields out of them";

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
  plugin: wordArb,
});

/** @hime5 vpa-lintframe.test.targets.own-layers */
const OWN_LAYERS: Readonly<Record<string, Own>> = {
  nothing: {},
  word: { marker: "left" },
  list: { marker: ["left"] },
  "list and word": { marker: ["right"], tools: "left" },
  "one tool": { tools: { one: "left" } },
  "two tools": { tools: { one: "right", two: ["left"] } },
  "deep tool": { tools: { two: { deep: "left" } } },
  "deeper tool": { tools: { two: { deeper: ["right"] } } },
};

/** @hime5 vpa-lintframe.test.targets.own-layer-arb */
const ownLayerArb = constantFrom(...Rec.keys(OWN_LAYERS));

/** @hime5 vpa-lintframe.test.targets.own-plan-arb */
const ownPlanArb = record({
  isNested: boolean(),
  base: ownLayerArb,
  preset: ownLayerArb,
  own: ownLayerArb,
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
  extends: below,
  plugins: Rec.getSomes({ notes: pipe(writtenWord(layer.plugin), Option.map(pluginOf)) }),
  rules: rulesOf(layer),
  overrides: pipe(
    layer.overrides,
    Arr.map((override) => ({ files: [override.files], rules: rulesOf(override) })),
  ),
  ignores: [layer.ignores],
});

interface Stack<Of> {
  readonly isNested: boolean;
  readonly base: Of;
  readonly preset: Of;
  readonly own: Of;
}

const composed = <Of>(
  { base, preset, own, isNested }: Stack<Of>,
  settings: (layer: Of, below: readonly Settings[]) => Settings,
): Settings => {
  const lowest = settings(base, []);
  if (isNested) {
    return settings(own, [settings(preset, [lowest])]);
  }
  return settings(own, [lowest, settings(preset, [])]);
};

const ownOf = (name: string): Own =>
  pipe(
    Rec.get(OWN_LAYERS, name),
    Option.getOrElse(() => ({})),
  );

const ownSettings = (plan: OwnPlan): Settings =>
  composed(plan, (name, below) => ({ ...ownOf(name), extends: below, rules: {} }));

const isKeyed = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isObject(value) && !Arr.isArray(value);

const writtenIn =
  (place: string) =>
  (value: unknown): readonly Written[] => {
    if (isKeyed(value)) {
      return pipe(
        Rec.toEntries(value),
        Arr.flatMap(([key, inner]) => writtenIn(`${place}${key}/`)(inner)),
      );
    }
    return [{ place, value }];
  };

const inPlaces = (written: readonly Written[]): Readonly<Record<string, unknown>> =>
  pipe(
    written,
    Arr.map(({ place, value }) => [place, value] as const),
    Rec.fromEntries,
  );

const overlap = (one: string, other: string): boolean =>
  Str.startsWith(one)(other) || Str.startsWith(other)(one);

const leftOf = ({ base, preset, own }: OwnPlan): readonly Written[] => {
  const written = pipe([base, preset, own], Arr.map(ownOf), Arr.map(writtenIn("")));
  return pipe(
    written,
    Arr.flatMap((layer, index) => {
      const above = pipe(written, Arr.drop(index), Arr.flatten);
      return pipe(
        layer,
        Arr.filter((one) =>
          pipe(
            above,
            Arr.every((other) => Arr.contains(layer, other) || !overlap(one.place, other.place)),
          ),
        ),
      );
    }),
  );
};

const layersOf = ({ base, preset, own }: Plan): readonly Layer[] => [base, preset, own];

const lastPlugin = (plan: Plan): Option.Option<string> =>
  pipe(
    layersOf(plan),
    Arr.map((layer) => layer.plugin),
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
  const plugin = Option.toArray(lastPlugin(plan));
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
  const folded = fold(composed(plan, settingsOf));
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

type Driver<Of> = (
  plan: Of,
  observe: (checkpoint: string, value: unknown) => void,
) => Promise<void>;

const observed =
  <Of>(checkpoint: string, read: (plan: Of) => unknown): Driver<Of> =>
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

/** @hime5 vpa-lintframe.test.targets.own-states */
const OWN_STATES: readonly (readonly [string, string, string])[] = [
  ["one tool", "deep tool", "deeper tool"],
  ["two tools", "list and word", "one tool"],
];

oracleProperty({
  id: "vpa-lintframe.targets.own-fields",
  owns: ["src/fold.ts#fold"],
  law: {
    statement:
      "The settings that a linter receives hold everything that a layer writes into the linter's own fields, except where a layer above it writes the same place, a place inside it or one around it. A list is one value. None of the fields that the frame reads itself is among them.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings",
    limits: "Three layers, nested or side by side, two own fields, and objects up to three deep.",
  },
  histories: {
    arbitrary: ownPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: pipe(OWN_STATES, Arr.map(stackedText)),
    constructed: pipe(
      OWN_STATES,
      Arr.map(([base, preset, own]) => ({
        name: `${base}, ${preset}, ${own}`,
        enters: [stackedText([base, preset, own])],
        build: (generated: OwnPlan): OwnPlan => ({ ...generated, base, preset, own }),
      })),
    ),
  },
  reached: ({ base, preset, own }) =>
    pipe(
      OWN_STATES,
      Arr.map(stackedText),
      Arr.filter((state) => state === stackedText([base, preset, own])),
    ),
  model: (plan) => inPlaces(leftOf(plan)),
  driver: observed(OWN, (plan: OwnPlan) => {
    const { own } = fold(ownSettings(plan));
    return inPlaces(writtenIn("")({ ...own }));
  }),
  check: (_plan, observations, expected) =>
    differs(OWN, OWN_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "passes the fields of the frame on",
      law: OWN_LAW,
      driver: observed(OWN, (plan: OwnPlan) => inPlaces(writtenIn("")({ ...ownSettings(plan) }))),
    },
  ],
});
