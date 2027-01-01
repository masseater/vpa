import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { layersOf } from "./layers.ts";
import type { LintSettings, RuleEntry, RuleMeta } from "./settings.ts";
import { writtenOptions } from "./written-options.ts";

/** @hime5 vpa-lintframe.test.written-options.settings */
type Settings = LintSettings<RuleMeta, object>;

/** @hime5 vpa-lintframe.test.written-options.name */
type Name = "dashes" | "links";

/** @hime5 vpa-lintframe.test.written-options.entries */
type Entries = Readonly<Record<Name, string>>;

/** @hime5 vpa-lintframe.test.written-options.layer */
interface Layer extends Entries {
  readonly overrides: readonly Entries[];
}

/** @hime5 vpa-lintframe.test.written-options.plan */
interface Plan {
  readonly isNested: boolean;
  readonly base: Layer;
  readonly preset: Layer;
  readonly own: Layer;
}

/** @hime5 vpa-lintframe.test.written-options.placed */
interface Placed {
  readonly place: string;
  readonly word: string;
}

/** @hime5 vpa-lintframe.test.written-options.reading */
interface Reading {
  readonly isGiven: boolean;
  readonly read: readonly string[];
}

/** @hime5 vpa-lintframe.test.written-options.runs */
const RUNS = 200;

/** @hime5 vpa-lintframe.test.written-options.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.written-options.most-overrides */
const MOST_OVERRIDES = 2;

/** @hime5 vpa-lintframe.test.written-options.law */
const LAW = "every entry is read where it is written, whether another layer replaces it or not";

/** @hime5 vpa-lintframe.test.written-options.read */
const READ = "read";

/** @hime5 vpa-lintframe.test.written-options.names */
const NAMES: readonly Name[] = ["dashes", "links"];

/** @hime5 vpa-lintframe.test.written-options.absent */
const ABSENT = "absent";

/** @hime5 vpa-lintframe.test.written-options.off */
const OFF = "off";

/** @hime5 vpa-lintframe.test.written-options.bare */
const BARE = "error";

/** @hime5 vpa-lintframe.test.written-options.options */
const OPTIONS = ["few", "many"];

/** @hime5 vpa-lintframe.test.written-options.nothing */
const NOTHING = "nothing";

/** @hime5 vpa-lintframe.test.written-options.entry-arb */
const entryArb = constantFrom(ABSENT, OFF, BARE, ...OPTIONS);

/** @hime5 vpa-lintframe.test.written-options.layer-arb */
const layerArb = record({
  dashes: entryArb,
  links: entryArb,
  overrides: array(record({ dashes: entryArb, links: entryArb }), { maxLength: MOST_OVERRIDES }),
});

/** @hime5 vpa-lintframe.test.written-options.plan-arb */
const planArb = record({ isNested: boolean(), base: layerArb, preset: layerArb, own: layerArb });

const entryOf = (word: string): Option.Option<RuleEntry> => {
  if (word === OFF || word === BARE) {
    return Option.some(word);
  }
  return pipe(
    Option.liftPredicate(word, (given) => Arr.contains(OPTIONS, given)),
    Option.map((max) => ["error", { max }]),
  );
};

const rulesOf = ({ dashes, links }: Entries): Readonly<Record<string, RuleEntry>> =>
  Rec.getSomes({ "notes/dashes": entryOf(dashes), "notes/links": entryOf(links) });

const settingsOf = (layer: Layer, below: readonly Settings[]): Settings => ({
  extends: below,
  rules: rulesOf(layer),
  overrides: pipe(
    layer.overrides,
    Arr.map((entries) => ({ files: ["**"], rules: rulesOf(entries) })),
  ),
});

const composed = ({ base, preset, own, isNested }: Plan): Settings => {
  const lowest = settingsOf(base, []);
  if (isNested) {
    return settingsOf(own, [settingsOf(preset, [lowest])]);
  }
  return settingsOf(own, [lowest, settingsOf(preset, [])]);
};

const placesIn = ({ isNested }: Plan): readonly string[] => {
  if (isNested) {
    return ["extends/0/extends/0/", "extends/0/", ""];
  }
  return ["extends/0/", "extends/1/", ""];
};

const stackedIn = (plan: Plan): readonly (readonly [string, Layer])[] =>
  Arr.zip(placesIn(plan), [plan.base, plan.preset, plan.own]);

const inRules = (plan: Plan, name: Name): readonly Placed[] =>
  pipe(
    stackedIn(plan),
    Arr.map(([place, layer]) => ({ place: `${place}rules/notes/${name}`, word: layer[name] })),
  );

const inOverrides = (plan: Plan, name: Name): readonly Placed[] =>
  pipe(
    stackedIn(plan),
    Arr.flatMap(([place, { overrides }]) =>
      pipe(
        overrides,
        Arr.map((entries, index) => ({
          place: `${place}overrides/${String(index)}/rules/notes/${name}`,
          word: entries[name],
        })),
      ),
    ),
  );

const readNext =
  (countsBelow: boolean) =>
  ({ isGiven, read }: Reading, { place, word }: Placed): Reading => {
    if (Arr.contains(OPTIONS, word)) {
      return { isGiven: isGiven || countsBelow, read: [...read, `${place}/1 as ${word}`] };
    }
    if (word === BARE && !isGiven) {
      return { isGiven: true, read: [...read, `${place} as ${NOTHING}`] };
    }
    return { isGiven, read };
  };

const readFor =
  (plan: Plan) =>
  (name: Name): readonly string[] => {
    const start: Reading = { isGiven: false, read: [] };
    const below = Arr.reduce(inRules(plan, name), start, readNext(true));
    const { read } = Arr.reduce(inOverrides(plan, name), below, readNext(false));
    return pipe(
      read,
      Arr.map((text) => `notes/${name} from ${text}`),
    );
  };

const inOrder = (lines: readonly string[]): readonly string[] => pipe(lines, Arr.sortBy(Str.Order));

const optionsText = (options: Readonly<Record<string, unknown>>): string =>
  pipe(Rec.get(options, "max"), Option.match({ onNone: () => NOTHING, onSome: String }));

const observedIn = (plan: Plan): readonly string[] =>
  pipe(
    composed(plan),
    layersOf,
    writtenOptions,
    Arr.map(({ id, at, options }) => {
      const place = pipe(at, Arr.map(String), Arr.join("/"));
      return `${id} from ${place} as ${optionsText(options)}`;
    }),
    inOrder,
  );

const wordsIn = (plan: Plan): string =>
  pipe(
    [...inRules(plan, "dashes"), ...inOverrides(plan, "dashes")],
    Arr.map(({ word }) => word),
    Arr.join(", "),
  );

const layerOf = (dashes: string, overrides: readonly string[] = []): Layer => ({
  dashes,
  links: ABSENT,
  overrides: pipe(
    overrides,
    Arr.map((word) => ({ dashes: word, links: ABSENT })),
  ),
});

/** @hime5 vpa-lintframe.test.written-options.states */
const STATES: readonly Omit<Plan, "isNested">[] = [
  { base: layerOf("few"), preset: layerOf(OFF), own: layerOf(BARE) },
  { base: layerOf(BARE), preset: layerOf("few"), own: layerOf("many") },
  { base: layerOf(OFF), preset: layerOf(BARE, [BARE]), own: layerOf(BARE) },
  { base: layerOf(ABSENT, ["few", BARE]), preset: layerOf(ABSENT, [BARE]), own: layerOf(OFF) },
  { base: layerOf(ABSENT, [BARE]), preset: layerOf("many"), own: layerOf(ABSENT, ["few"]) },
];

const stateText = (state: Omit<Plan, "isNested">): string => wordsIn({ ...state, isNested: true });

oracleProperty({
  id: "vpa-lintframe.written-options.entries",
  owns: [
    "src/settings/written-options.ts#writtenOptions",
    "src/settings/entries.ts#ruleEntries",
    "src/settings/entries.ts#overrideEntries",
    "src/settings/entries.ts#overridesIn",
    "src/settings/layers.ts#layersOf",
  ],
  law: {
    statement:
      "Every entry with options is read at the place where it is written, in the rules and the overrides of every layer, also when another layer replaces it. An entry without options takes those of the layers below it. Where there are none, the first such entry of a rule is read as an empty object: the lowest in rules, else the lowest in overrides.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings",
    limits: "Three layers, nested or side by side, two rules and at most two overrides a layer.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: pipe(STATES, Arr.map(stateText)),
    constructed: pipe(
      STATES,
      Arr.map((state) => ({
        name: stateText(state),
        enters: [stateText(state)],
        build: ({ isNested }: Plan): Plan => ({ isNested, ...state }),
      })),
    ),
  },
  reached: (plan) =>
    pipe(
      STATES,
      Arr.map(stateText),
      Arr.filter((state) => state === wordsIn(plan)),
    ),
  model: (plan) => pipe(NAMES, Arr.flatMap(readFor(plan)), inOrder),
  driver: (plan, observe) =>
    Effect.sync((): unknown => observedIn(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((read) =>
        Effect.sync(() => {
          observe(READ, read);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(
      READ,
      LAW,
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
  calibrations: [
    {
      name: "reads only what no layer replaces",
      law: LAW,
      history: {
        constructed: stateText({
          base: layerOf(BARE),
          preset: layerOf("few"),
          own: layerOf("many"),
        }),
      },
      corrupt: (): readonly Observation[] => [
        { checkpoint: READ, value: ["notes/dashes from rules/notes/dashes/1 as many"] },
      ],
    },
  ],
});
