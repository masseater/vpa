import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record, uniqueArray } from "fast-check";

import { lineOf } from "#/misfit/index.ts";
import { layersOf } from "#/settings/index.ts";
import type { LintSettings, Override as RuleOverride, RuleMeta } from "#/settings/index.ts";

import { idleIn } from "./idle.ts";

type RuleEntry = RuleOverride["rules"][string];

/** @hime5 vpa-lintframe.test.idle.settings */
type Settings = LintSettings<RuleMeta, object>;

/** @hime5 vpa-lintframe.test.idle.override */
interface Override {
  readonly files: readonly string[];
  readonly entry: string;
}

/** @hime5 vpa-lintframe.test.idle.layer */
interface Layer {
  readonly entry: string;
  readonly overrides: readonly Override[];
  readonly ignores: readonly string[];
}

/** @hime5 vpa-lintframe.test.idle.plan */
interface Plan {
  readonly listed: readonly string[];
  readonly isNested: boolean;
  readonly base: Layer;
  readonly preset: Layer;
  readonly own: Layer;
}

/** @hime5 vpa-lintframe.test.idle.judged */
interface Judged {
  readonly place: string;
  readonly globs: readonly string[];
  readonly beside: readonly string[];
  readonly files: readonly string[];
}

/** @hime5 vpa-lintframe.test.idle.word */
interface Word {
  readonly entry: string;
  readonly layer: number;
  readonly place: string;
  readonly files: readonly string[];
}

/** @hime5 vpa-lintframe.test.idle.runs */
const RUNS = 300;

/** @hime5 vpa-lintframe.test.idle.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.idle.most */
const MOST = 2;

/** @hime5 vpa-lintframe.test.idle.law */
const LAW = "what the repository writes has an effect on one of its files";

/** @hime5 vpa-lintframe.test.idle.told */
const TOLD = "told";

/** @hime5 vpa-lintframe.test.idle.id */
const ID = "notes/one";

/** @hime5 vpa-lintframe.test.idle.selected */
const SELECTED = "**/*.md";

/** @hime5 vpa-lintframe.test.idle.paths */
const PATHS = ["a.md", "docs/b.md", "docs/old/c.md", "docs/d.ts"];

/** @hime5 vpa-lintframe.test.idle.globs */
const GLOBS: Readonly<Record<string, (path: string) => boolean>> = {
  [SELECTED]: Str.endsWith(".md"),
  "docs/**": Str.startsWith("docs/"),
  "docs/old/**": Str.startsWith("docs/old/"),
  "a.md": (path) => path === "a.md",
  "**/*.ts": Str.endsWith(".ts"),
};

/** @hime5 vpa-lintframe.test.idle.back */
const BACK = "!";

/** @hime5 vpa-lintframe.test.idle.absent */
const ABSENT = "absent";

/** @hime5 vpa-lintframe.test.idle.off */
const OFF = "off";

/** @hime5 vpa-lintframe.test.idle.on */
const ON = "error";

/** @hime5 vpa-lintframe.test.idle.tuned */
const TUNED = "tuned";

/** @hime5 vpa-lintframe.test.idle.lines */
const LINES = [
  ...Rec.keys(GLOBS),
  ...pipe(
    Rec.keys(GLOBS),
    Arr.map((glob) => `${BACK}${glob}`),
  ),
];

/** @hime5 vpa-lintframe.test.idle.entry-arb */
const entryArb = constantFrom(ABSENT, OFF, ON, TUNED);

/** @hime5 vpa-lintframe.test.idle.lines-arb */
const linesArb = array(constantFrom(...LINES), { maxLength: MOST });

/** @hime5 vpa-lintframe.test.idle.layer-arb */
const layerArb = record({
  entry: entryArb,
  overrides: array(record({ files: linesArb, entry: entryArb }), { maxLength: MOST }),
  ignores: linesArb,
});

/** @hime5 vpa-lintframe.test.idle.plan-arb */
const planArb = record({
  listed: uniqueArray(constantFrom(...PATHS)),
  isNested: boolean(),
  base: layerArb,
  preset: layerArb,
  own: layerArb,
});

const isBack = Str.startsWith(BACK);

const globOf = (line: string): string => pipe(Str.split(line, BACK), Arr.lastNonEmpty);

const covers = (line: string, path: string): boolean =>
  pipe(
    Rec.get(GLOBS, globOf(line)),
    Option.exists((isCovered) => isCovered(path)),
  );

const takes = (lines: readonly string[], path: string): boolean =>
  pipe(
    lines,
    Arr.some((line) => !isBack(line) && covers(line, path)),
  );

const bringsBack = (lines: readonly string[], path: string): boolean =>
  pipe(
    lines,
    Arr.some((line) => isBack(line) && covers(line, path)),
  );

const isMet = (lines: readonly string[], path: string): boolean =>
  takes(lines, path) && !bringsBack(lines, path);

const rulesOf = (entry: string): Readonly<Record<string, RuleEntry>> => {
  if (entry === OFF || entry === ON) {
    return Rec.singleton(ID, entry);
  }
  if (entry === TUNED) {
    return Rec.singleton(ID, ["error", {}]);
  }
  return {};
};

const settingsOf = (layer: Layer, below: readonly Settings[]): Settings => ({
  extends: below,
  rules: rulesOf(layer.entry),
  overrides: pipe(
    layer.overrides,
    Arr.map(({ files, entry }) => ({ files, rules: rulesOf(entry) })),
  ),
  ignores: layer.ignores,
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

const stackedIn = ({ base, preset, own }: Plan): readonly Layer[] => [base, preset, own];

const ignoresIn = (plan: Plan): readonly string[] =>
  pipe(
    stackedIn(plan),
    Arr.flatMap(({ ignores }) => ignores),
  );

const selectedIn = ({ listed }: Plan): readonly string[] =>
  pipe(
    listed,
    Arr.filter((path) => covers(SELECTED, path)),
  );

const targetsIn = (plan: Plan): readonly string[] =>
  pipe(
    selectedIn(plan),
    Arr.filter((path) => !isMet(ignoresIn(plan), path)),
  );

const whyIdle = ({ files, beside }: Judged, line: string): Option.Option<string> => {
  const met = pipe(
    files,
    Arr.filter((path) => covers(line, path)),
  );
  if (Arr.isReadonlyArrayEmpty(met)) {
    return Option.some("に当たる対象のファイルが無い");
  }
  const isTaken = (path: string): boolean => takes(beside, path);
  if (isBack(line)) {
    return Option.liftPredicate(
      "は効いていない。当たるファイルに、ほかの行が 1 つも当たらない",
      () => !pipe(met, Arr.some(isTaken)),
    );
  }
  return Option.liftPredicate("は効いていない。当たるファイルを ! の行が全部戻している", () =>
    pipe(
      met,
      Arr.every((path) => bringsBack(beside, path)),
    ),
  );
};

const idleLinesIn = (judged: Judged): readonly string[] =>
  pipe(
    judged.globs,
    Arr.map((line, index) =>
      pipe(
        whyIdle(judged, line),
        Option.map((why) => `${judged.place}[${String(index)}]: ${line} ${why}`),
      ),
    ),
    Arr.getSomes,
  );

const idleOverridesIn = (plan: Plan): readonly string[] =>
  pipe(
    plan.own.overrides,
    Arr.flatMap(({ files }, index) => {
      const place = `["overrides"][${String(index)}]["files"]`;
      if (Arr.isReadonlyArrayEmpty(files)) {
        return [`${place}: files が空で、どのファイルにも当たらない`];
      }
      return idleLinesIn({ place, globs: files, beside: files, files: targetsIn(plan) });
    }),
  );

const wordsIn = (plan: Plan): readonly Word[] =>
  pipe(
    Arr.zip(placesIn(plan), stackedIn(plan)),
    Arr.map(([place, { entry }], layer) => ({
      entry,
      layer,
      place: `${place}["rules"]["${ID}"]`,
      files: [SELECTED],
    })),
    Arr.filter(({ entry }) => entry !== ABSENT),
  );

const overridesIn = (plan: Plan): readonly Word[] =>
  pipe(
    Arr.zip(placesIn(plan), stackedIn(plan)),
    Arr.flatMap(([place, { overrides }], layer) =>
      pipe(
        overrides,
        Arr.map(({ entry, files }, index) => ({
          entry,
          layer,
          place: `${place}["overrides"][${String(index)}]`,
          files,
        })),
      ),
    ),
    Arr.filter(({ entry }) => entry !== ABSENT),
  );

const lastWordFor = (plan: Plan, path: string): Option.Option<Word> =>
  pipe(
    overridesIn(plan),
    Arr.findLast(({ files }) => isMet(files, path)),
  );

const lostOffsIn = (plan: Plan): readonly string[] =>
  pipe(
    Arr.last(wordsIn(plan)),
    Option.filter(({ entry }) => entry === OFF),
    Option.toArray,
    Arr.flatMap((off) =>
      pipe(
        targetsIn(plan),
        Arr.map((path) => lastWordFor(plan, path)),
        Arr.getSomes,
        Arr.filter(({ entry, layer }) => entry !== OFF && layer < off.layer),
        Arr.map(
          ({ place, files }) =>
            `${off.place}: off は効いていない。${place} が ${Arr.join(files, ", ")} で有効にしている。overrides に同じ files で off を書く`,
        ),
      ),
    ),
    Arr.dedupe,
  );

const hiderOf = (plan: Plan, path: string): Option.Option<Word> => {
  const covering = pipe(
    overridesIn(plan),
    Arr.filter(({ files }) => isMet(files, path)),
  );
  return pipe(
    Arr.last(covering),
    Option.filter(({ entry }) => entry === OFF),
    Option.orElse(() =>
      pipe(
        covering,
        Arr.findLast(({ entry }) => entry === TUNED && plan.own.entry === TUNED),
      ),
    ),
  );
};

const lostEntriesIn = (plan: Plan): readonly string[] =>
  pipe(
    targetsIn(plan),
    Arr.map((path) => hiderOf(plan, path)),
    Option.all,
    Option.filter(() => plan.own.entry === ON || plan.own.entry === TUNED),
    Option.filter(Arr.some(({ layer }) => stackedIn(plan)[layer] !== plan.own)),
    Option.toArray,
    Arr.flatten,
    Arr.map(
      ({ place, files }) =>
        `["rules"]["${ID}"]: どのファイルにも効いていない。${place} が ${Arr.join(files, ", ")} で上書きしている。overrides に同じ files で書く`,
    ),
    Arr.dedupe,
  );

const inOrder = (lines: readonly string[]): readonly string[] => pipe(lines, Arr.sortBy(Str.Order));

const idleOf = (plan: Plan): readonly string[] => [
  ...lostOffsIn(plan),
  ...lostEntriesIn(plan),
  ...idleLinesIn({
    place: '["ignores"]',
    globs: plan.own.ignores,
    beside: ignoresIn(plan),
    files: selectedIn(plan),
  }),
  ...idleOverridesIn(plan),
];

/** @hime5 vpa-lintframe.test.idle.quiet */
const QUIET: Layer = { entry: ABSENT, overrides: [], ignores: [] };

/** @hime5 vpa-lintframe.test.idle.calm */
const CALM: Plan = { listed: PATHS, isNested: false, base: QUIET, preset: QUIET, own: QUIET };

/** @hime5 vpa-lintframe.test.idle.states */
const STATES: Readonly<Record<string, Plan>> = {
  "an ignored glob that no selected file meets": {
    ...CALM,
    own: { ...QUIET, ignores: ["**/*.ts"] },
  },
  "an ignored glob whose files all come back": {
    ...CALM,
    preset: { ...QUIET, ignores: ["!docs/**"] },
    own: { ...QUIET, ignores: ["docs/old/**"] },
  },
  "a ! line that brings nothing back": {
    ...CALM,
    own: { ...QUIET, ignores: ["a.md", "!docs/**"] },
  },
  "a ! line that brings a file back from a lower layer": {
    ...CALM,
    base: { ...QUIET, ignores: ["docs/**"] },
    own: { ...QUIET, ignores: ["!docs/old/**"] },
  },
  "an override of a file that is ignored": {
    ...CALM,
    own: {
      entry: ON,
      overrides: [{ files: ["docs/old/**"], entry: OFF }],
      ignores: ["docs/**"],
    },
  },
  "an override without files": {
    ...CALM,
    own: { ...QUIET, overrides: [{ files: [], entry: OFF }] },
  },
  "an off that a lower override beats": {
    ...CALM,
    base: { ...QUIET, overrides: [{ files: ["docs/**"], entry: ON }] },
    own: { ...QUIET, entry: OFF },
  },
  "an off that an override of its own layer lifts": {
    ...CALM,
    preset: { ...QUIET, entry: OFF, overrides: [{ files: ["docs/**"], entry: ON }] },
  },
  "an off that is repeated for the same files": {
    ...CALM,
    base: { ...QUIET, overrides: [{ files: ["docs/**"], entry: ON }] },
    own: { ...QUIET, entry: OFF, overrides: [{ files: ["docs/**"], entry: OFF }] },
  },
  "options that a lower override replaces for every file": {
    ...CALM,
    base: { ...QUIET, overrides: [{ files: [SELECTED], entry: TUNED }] },
    own: { ...QUIET, entry: TUNED },
  },
  "options that a lower override replaces for some files": {
    ...CALM,
    base: { ...QUIET, overrides: [{ files: ["docs/**"], entry: TUNED }] },
    own: { ...QUIET, entry: TUNED },
  },
  "a rule that a lower override turns off for every file": {
    ...CALM,
    base: { ...QUIET, overrides: [{ files: [SELECTED], entry: OFF }] },
    own: { ...QUIET, entry: ON },
  },
  "an off that a lower override beats for no file": {
    ...CALM,
    listed: ["a.md"],
    base: { ...QUIET, overrides: [{ files: ["docs/**"], entry: ON }] },
    own: { ...QUIET, entry: OFF },
  },
};

const layerText = ({ entry, overrides, ignores }: Layer): string => {
  const texts = pipe(
    overrides,
    Arr.map((override) => `${override.entry} in ${Arr.join(override.files, " ")}`),
  );
  return `${entry}, ${Arr.join(texts, ", ")}, without ${Arr.join(ignores, " ")}`;
};

const planText = ({ listed, isNested, base, preset, own }: Plan): string => {
  const layers = pipe([base, preset, own], Arr.map(layerText), Arr.join("; "));
  return `${Arr.join(listed, " ")}: ${layers}; ${String(isNested)}`;
};

oracleProperty({
  id: "vpa-lintframe.idle.settings",
  owns: [
    "src/resolve-rules/find-idle/idle.ts#idleIn",
    "src/resolve-rules/find-idle/idle-globs.ts#idleGlobs",
    "src/resolve-rules/find-idle/lost-offs.ts#contestedOffs",
    "src/resolve-rules/find-idle/lost-offs.ts#lostOff",
    "src/resolve-rules/find-idle/lost-entries.ts#contestedEntries",
    "src/resolve-rules/find-idle/lost-entries.ts#lostEntry",
    "src/settings/layers.ts#layersOf",
  ],
  law: {
    statement:
      "A line of ignores that the repository wrote itself leaves out a file that the linter selects and no ! line brings back, a glob of its overrides covers a file that the linter checks, and a ! line brings back a file that another line takes; otherwise it is told, with its place. An off that is the last word of rules is told together with each override of a lower layer that turns the rule on for a file that the linter checks, unless a later override decides about this file. An error that the repository wrote itself, with or without options, is told with the overrides that hide it when they turn the rule off or replace the options for every file that the linter checks and one of them is of a lower layer. Lines that come through extends are told only as such an override.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Settings",
    limits:
      "Four files, one rule, three layers, nested or side by side, with at most two overrides and two lines a list.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(STATES),
    constructed: pipe(
      Rec.toEntries(STATES),
      Arr.map(([name, plan]) => ({ name, enters: [name], build: (): Plan => plan })),
    ),
  },
  reached: (plan) =>
    pipe(
      Rec.toEntries(STATES),
      Arr.filter(([, state]) => planText(state) === planText(plan)),
      Arr.map(([name]) => name),
    ),
  model: (plan) => inOrder(idleOf(plan)),
  driver: (plan, observe) =>
    Effect.sync((): unknown => {
      const layers = layersOf(composed(plan));
      return pipe(idleIn({ layers, files: [SELECTED] })(plan.listed), Arr.map(lineOf), inOrder);
    }).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((told) =>
        Effect.sync(() => {
          observe(TOLD, told);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(
      TOLD,
      LAW,
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
  calibrations: [
    {
      name: "tells nothing",
      law: LAW,
      history: { constructed: "an off that a lower override beats" },
      corrupt: (): readonly Observation[] => [{ checkpoint: TOLD, value: [] }],
    },
  ],
});
