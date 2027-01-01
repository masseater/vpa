import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { layersOf } from "#/settings/index.ts";
import type { LintSettings, NativePlugin, Plugin, RuleMeta } from "#/settings/index.ts";

import { clashesIn } from "./plugins.ts";

/** @hime5 vpa-lintframe.test.plugins.settings */
type Settings = LintSettings<RuleMeta, object>;

/** @hime5 vpa-lintframe.test.plugins.name */
type Name = "notes" | "tools";

/** @hime5 vpa-lintframe.test.plugins.layer */
type Layer = Readonly<Record<Name, string>>;

/** @hime5 vpa-lintframe.test.plugins.plan */
interface Plan {
  readonly isNested: boolean;
  readonly base: Layer;
  readonly preset: Layer;
  readonly own: Layer;
}

/** @hime5 vpa-lintframe.test.plugins.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.plugins.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.plugins.law */
const LAW = "a name stands for one plugin in all layers";

/** @hime5 vpa-lintframe.test.plugins.clashes */
const CLASHES = "clashes";

/** @hime5 vpa-lintframe.test.plugins.names */
const NAMES: readonly Name[] = ["notes", "tools"];

/** @hime5 vpa-lintframe.test.plugins.absent */
const ABSENT = "absent";

/** @hime5 vpa-lintframe.test.plugins.left */
const LEFT = "left";

/** @hime5 vpa-lintframe.test.plugins.right */
const RIGHT = "right";

/** @hime5 vpa-lintframe.test.plugins.rust */
const RUST = "Rust";

/** @hime5 vpa-lintframe.test.plugins.other-rust */
const OTHER_RUST = "other Rust";

const pluginOf = (description: string): Plugin<RuleMeta> => ({
  rules: { one: { meta: { description } } },
});

/** @hime5 vpa-lintframe.test.plugins.scripted */
const SCRIPTED = { [LEFT]: pluginOf("the same"), [RIGHT]: pluginOf("the same") };

/** @hime5 vpa-lintframe.test.plugins.word-arb */
const wordArb = constantFrom(ABSENT, LEFT, RIGHT, RUST, OTHER_RUST);

/** @hime5 vpa-lintframe.test.plugins.layer-arb */
const layerArb = record({ notes: wordArb, tools: wordArb });

/** @hime5 vpa-lintframe.test.plugins.plan-arb */
const planArb = record({ isNested: boolean(), base: layerArb, preset: layerArb, own: layerArb });

const writtenAs = (word: string): Option.Option<Plugin<RuleMeta> | NativePlugin> => {
  if (word === ABSENT) {
    return Option.none();
  }
  return pipe(
    Rec.get<string, Plugin<RuleMeta> | NativePlugin>(SCRIPTED, word),
    Option.orElse(() => Option.some({ native: `file:///${word}/Cargo.toml` })),
  );
};

const settingsOf = (layer: Layer, below: readonly Settings[]): Settings => ({
  extends: below,
  plugins: pipe(layer, Rec.map(writtenAs), Rec.getSomes),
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
    return ['["extends"][0]["extends"][0]', '["extends"][0]', ""];
  }
  return ['["extends"][0]', '["extends"][1]', ""];
};

const wordsFor =
  ({ base, preset, own }: Plan) =>
  (name: Name): readonly string[] => [base[name], preset[name], own[name]];

const clashOf =
  (plan: Plan) =>
  (name: Name): Option.Option<string> => {
    const written = pipe(
      Arr.zip(wordsFor(plan)(name), placesIn(plan)),
      Arr.filter(([word]) => word !== ABSENT),
    );
    const words = new Set(
      pipe(
        written,
        Arr.map(([word]) => word),
      ),
    );
    const places = pipe(
      written,
      Arr.map(([, place]) => `${place}["plugins"]["${name}"]`),
    );
    const clash = `${name}: ${Arr.join(places, ", ")}`;
    return Option.liftPredicate(clash, () => words.size > Arr.length(["one"]));
  };

const inOrder = (lines: readonly string[]): readonly string[] => pipe(lines, Arr.sortBy(Str.Order));

const planText = (plan: Plan): string => Arr.join(wordsFor(plan)("notes"), ", below ");

const planWith = (
  [base, preset, own]: readonly [string, string, string],
  generated: Plan,
): Plan => ({
  isNested: generated.isNested,
  base: { ...generated.base, notes: base },
  preset: { ...generated.preset, notes: preset },
  own: { ...generated.own, notes: own },
});

/** @hime5 vpa-lintframe.test.plugins.states */
const STATES: readonly (readonly [string, string, string])[] = [
  [LEFT, RIGHT, ABSENT],
  [LEFT, ABSENT, RIGHT],
  [LEFT, LEFT, LEFT],
  [RUST, RUST, ABSENT],
  [RUST, ABSENT, OTHER_RUST],
  [LEFT, RUST, ABSENT],
];

const stateText = (state: readonly string[]): string => Arr.join(state, ", below ");

oracleProperty({
  id: "vpa-lintframe.plugins.clashes",
  owns: ["src/resolve-rules/plugins.ts#clashesIn", "src/settings/layers.ts#layersOf"],
  law: {
    statement:
      "A name under plugins is refused exactly when two layers write different plugins under it, with every place that writes it. The same object is one plugin, however often it is written, and so is a Rust plugin of the same module. Two objects with the same rules are two plugins.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings",
    limits: "Three layers, nested or side by side, two names, and two plugins of each kind.",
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
        build: (generated: Plan): Plan => planWith(state, generated),
      })),
    ),
  },
  reached: (plan) =>
    pipe(
      STATES,
      Arr.map(stateText),
      Arr.filter((state) => state === planText(plan)),
    ),
  model: (plan) => pipe(NAMES, Arr.map(clashOf(plan)), Arr.getSomes, inOrder),
  driver: (plan, observe) =>
    Effect.sync((): unknown => pipe(composed(plan), layersOf, clashesIn, inOrder)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((clashes) =>
        Effect.sync(() => {
          observe(CLASHES, clashes);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(
      CLASHES,
      LAW,
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
  calibrations: [
    {
      name: "lets the upper layer replace the plugin",
      law: LAW,
      history: { constructed: stateText([LEFT, ABSENT, RIGHT]) },
      corrupt: (): readonly Observation[] => [{ checkpoint: CLASHES, value: [] }],
    },
  ],
});
