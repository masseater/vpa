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

import type { NativeRule } from "#/resolve-rules/index.ts";
import { fold, layersOf } from "#/settings/index.ts";
import type {
  LintSettings,
  Override as RuleOverride,
  RuleMeta,
  RuleOptions,
} from "#/settings/index.ts";

import { grouped } from "./group.ts";
import { plannedAmong } from "./targets.ts";

type RuleEntry = RuleOverride["rules"][string];

/** @hime5 vpa-lintframe.test.targets.settings */
type Settings = LintSettings<RuleMeta, object>;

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
}

/** @hime5 vpa-lintframe.test.targets.plan */
interface Plan {
  readonly files: string;
  readonly isNested: boolean;
  readonly base: Layer;
  readonly preset: Layer;
  readonly own: Layer;
}

/** @hime5 vpa-lintframe.test.targets.linted */
interface Linted {
  readonly files: readonly (readonly (readonly string[])[])[];
  readonly groups: number;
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

/** @hime5 vpa-lintframe.test.targets.no-options */
const NO_OPTIONS = "no options";

/** @hime5 vpa-lintframe.test.targets.entry-arb */
const entryArb = constantFrom(ABSENT, "off", "error", ...OPTIONS);

/** @hime5 vpa-lintframe.test.targets.glob-arb */
const globArb = constantFrom(...Rec.keys(GLOBS));

/** @hime5 vpa-lintframe.test.targets.override-arb */
const overrideArb = record({ files: globArb, one: entryArb, two: entryArb });

/** @hime5 vpa-lintframe.test.targets.layer-arb */
const layerArb = record({
  one: entryArb,
  two: entryArb,
  overrides: array(overrideArb, { maxLength: MOST_OVERRIDES }),
  ignores: globArb,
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

const settingsOf = (layer: Layer, below: readonly Settings[]): Settings => ({
  extends: below,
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

const stackedIn = ({ base, preset, own }: Plan): readonly Layer[] => [base, preset, own];

const writtenFor =
  (plan: Plan, path: string) =>
  (name: Name): readonly string[] => {
    const layers = stackedIn(plan);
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

const rulesFor = (plan: Plan, path: string): readonly string[] =>
  pipe(
    NAMES,
    Arr.map((name) => ({ name, written: writtenFor(plan, path)(name) })),
    Arr.filter(({ written }) => Option.exists(Arr.last(written), (last) => last !== "off")),
    Arr.map(({ name, written }) => {
      const options = pipe(
        written,
        Arr.findLast((entry) => Arr.contains(OPTIONS, entry)),
        Option.getOrElse(() => NO_OPTIONS),
      );
      return `notes/${name} runs rule ${name} as notes/${name} with ${options}`;
    }),
  );

const isChecked = (plan: Plan, path: string): boolean => {
  const isIgnored = pipe(
    stackedIn(plan),
    Arr.some(({ ignores }) => covers(ignores, path)),
  );
  return covers(plan.files, path) && !isIgnored;
};

const textIn = (options: RuleOptions, name: string): string =>
  pipe(
    Rec.get(options, name),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => NO_OPTIONS),
  );

/** @hime5 vpa-lintframe.test.targets.plugins */
const PLUGINS = {
  notes: {
    rules: { one: { meta: { description: "one" } }, two: { meta: { description: "two" } } },
  },
};

const readAs = (id: string, written: RuleOptions): RuleOptions => ({
  read: `${id} with ${textIn(written, "max")}`,
});

const groupsOf = (plan: Plan): ReturnType<typeof grouped<RuleMeta | NativeRule>> => {
  const folded = fold(layersOf(composed(plan)));
  const prepared = { own: {}, folded, plugins: PLUGINS, optionsOf: readAs };
  return grouped(plannedAmong({ files: [plan.files], prepared })(LISTED));
};

const ruleText = ({ id, options, rule }: Active): string =>
  `${id} runs rule ${rule.meta.description} as ${textIn(options, "read")}`;

const lintedFrom = (plan: Plan): Linted => {
  const groups = groupsOf(plan);
  const files = pipe(
    LISTED,
    Arr.map((path) =>
      pipe(
        groups,
        Arr.filter((group) => Arr.contains(group.files, path)),
        Arr.map(({ rules }) => pipe(rules, Arr.map(ruleText))),
      ),
    ),
  );
  return { files, groups: Arr.length(groups) };
};

const expectedOf = (plan: Plan): Linted => {
  const files = pipe(
    LISTED,
    Arr.map((path) => {
      const rules = rulesFor(plan, path);
      const isLinted = isChecked(plan, path) && Arr.isReadonlyArrayNonEmpty(rules);
      return pipe(
        Option.liftPredicate(rules, () => isLinted),
        Option.toArray,
      );
    }),
  );
  const lists = pipe(Arr.flatten(files), Arr.map(Arr.join(", ")));
  return { files, groups: Arr.length(Arr.dedupe(lists)) };
};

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
    "src/select-targets/targets.ts#plannedAmong",
    "src/resolve-rules/active.ts#activeRules",
    "src/settings/fold.ts#fold",
    "src/settings/fold.ts#foldRules",
    "src/select-targets/group.ts#grouped",
  ],
  law: {
    statement:
      "Every listed file that the linter selects and no layer ignores is in exactly one group. The group holds the rules whose last entry, among the layers from the lowest up and then the overrides that cover the file, is not off, with what the frame read from the options written last, which an entry without options keeps. A file without such a rule is in no group, and files with the same rules share one.",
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
  model: expectedOf,
  driver: (plan, observe) =>
    Effect.sync(() => lintedFrom(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((linted) =>
        Effect.sync(() => {
          observe(GROUPS, linted);
        }),
      ),
      Effect.runPromise,
    ),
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
