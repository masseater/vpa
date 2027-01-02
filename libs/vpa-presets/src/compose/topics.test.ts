import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  identity,
  pipe,
} from "effect";

import { definePreset } from "#/define-preset.ts";
import type { Preset } from "#/define-preset.ts";

import { composeFrom } from "./compose.ts";
import { recordOf } from "./section.ts";
import { WAYS } from "./ways.test.fixture.ts";
import type { Way } from "./ways.test.fixture.ts";

/** @hime5 vpa-presets.test.topics.writing */
interface Writing {
  readonly kind: string;
  readonly value: unknown;
  readonly text: string;
}

/** @hime5 vpa-presets.test.topics.place */
interface Place {
  readonly fitting: readonly string[];
  readonly way: Way;
  readonly partWith: (value: unknown) => unknown;
  readonly toldOf: (writing: Writing) => readonly string[];
}

/** @hime5 vpa-presets.test.topics.placed-writing */
interface PlacedWriting {
  readonly place: string;
  readonly writing: string;
}

/** @hime5 vpa-presets.test.topics.empty-layer */
interface EmptyLayer {
  readonly path: string;
  readonly text: string;
  readonly part: object;
  readonly alone?: object;
}

/** @hime5 vpa-presets.test.topics.plan */
interface Plan {
  readonly empty: string;
  readonly way: Way;
  readonly isBeside: boolean;
}

/** @hime5 vpa-presets.test.topics.checkpoint */
const COMPOSED = "composed";

/** @hime5 vpa-presets.test.topics.config */
const CONFIG = "vite.config.ts";

/** @hime5 vpa-presets.test.topics.reason */
const REASON = "because";

/** @hime5 vpa-presets.test.topics.voices */
const VOICES: Readonly<Record<Way, string>> = {
  direct: `${CONFIG} `,
  local: `local/own「${REASON}」`,
};

/** @hime5 vpa-presets.test.topics.null */
const NULL = Option.getOrNull(Option.none<object>());

/** @hime5 vpa-presets.test.topics.object-kind */
const OBJECT_KIND = "object";

/** @hime5 vpa-presets.test.topics.look-alike */
const LOOK_ALIKE = "look-alike";

/** @hime5 vpa-presets.test.topics.list-kind */
const LIST_KIND = "array";

/** @hime5 vpa-presets.test.topics.text */
const TEXT = "string";

/** @hime5 vpa-presets.test.topics.other */
const OTHER = "other";

/** @hime5 vpa-presets.test.topics.absent */
const ABSENT = "undefined";

/** @hime5 vpa-presets.test.topics.writings */
const WRITINGS: Readonly<Record<string, Writing>> = {
  "an object without a prototype": {
    kind: LOOK_ALIKE,
    value: Object.setPrototypeOf({}, NULL),
    text: "{}",
  },
  "a map": { kind: LOOK_ALIKE, value: new Map(), text: "Map([])" },
  "an object": { kind: OBJECT_KIND, value: {}, text: "{}" },
  "a promise": { kind: LOOK_ALIKE, value: Promise.resolve({}), text: "Promise({})" },
  "a function": { kind: OTHER, value: (): object => ({}), text: "() => ({})" },
  "a list": { kind: LIST_KIND, value: ["src/**"], text: '["src/**"]' },
  "a text": { kind: TEXT, value: "src/**", text: '"src/**"' },
  false: { kind: OTHER, value: false, text: "false" },
  null: { kind: OTHER, value: NULL, text: "null" },
  [ABSENT]: { kind: ABSENT, value: Option.getOrUndefined(Option.none()), text: ABSENT },
};

const objectAt =
  (name: string, silent: readonly string[] = []) =>
  ({ kind, text }: Writing): readonly string[] => {
    if (Arr.contains(silent, kind)) {
      return [];
    }
    if (kind === OBJECT_KIND) {
      return [`${name}は空で、何も変えない`, "消す"];
    }
    return [`${name}は、ふつうのオブジェクトで書く`, `書いてあるのは ${text}`];
  };

const shapeAt =
  (key: string, way: Way = "direct") =>
  (
    fitting: string,
    partWith: (value: unknown) => unknown,
    ...places: readonly string[]
  ): Place => ({
    fitting: Str.split(fitting, " | "),
    way,
    partWith,
    toldOf: ({ text }) => [
      `${VOICES[way]}の ${key} の形が合わない`,
      ...pipe(
        places,
        Arr.flatMap((place) => [`Expected ${fitting}, got ${text}`, `  at ${place}`]),
      ),
    ],
  });

/** @hime5 vpa-presets.test.topics.nowhere */
const NOWHERE: Place = { fitting: [], way: "direct", partWith: identity, toldOf: () => [] };

const inLint = shapeAt("lint");

const inFallow = shapeAt("fallow");

/** @hime5 vpa-presets.test.topics.places */
const PLACES: Readonly<Record<string, Place>> = {
  "the config": { ...NOWHERE, toldOf: objectAt(`${CONFIG} の設定`, [OBJECT_KIND]) },
  presets: {
    ...NOWHERE,
    partWith: (presets) => ({ presets }),
    toldOf: objectAt(`${CONFIG} の presets `, [OBJECT_KIND, ABSENT]),
  },
  "the parts of a preset": {
    ...NOWHERE,
    way: "local",
    toldOf: objectAt(VOICES.local, [OBJECT_KIND, ABSENT]),
  },
  "a key": {
    ...NOWHERE,
    fitting: [OBJECT_KIND, LIST_KIND, TEXT, OTHER, ABSENT],
    partWith: (lint) => ({ lint }),
    toldOf: ({ text }) => [
      `${VOICES.direct}の lint の形が合わない`,
      `Expected ${OBJECT_KIND}, got ${text}`,
    ],
  },
  layers: inLint(
    `${TEXT} | ${LIST_KIND}`,
    (layers) => ({ lint: { extends: layers } }),
    '["extends"]',
  ),
  "a layer": {
    ...inLint(OBJECT_KIND, (layer) => ({ lint: { extends: ["base", layer] } }), '["extends"][1]'),
    fitting: [OBJECT_KIND, TEXT],
  },
  rules: inLint(OBJECT_KIND, (rules) => ({ lint: { rules } }), '["rules"]'),
  "rules of a layer": inLint(
    OBJECT_KIND,
    (rules) => ({ lint: { extends: [{ rules }] } }),
    '["extends"][0]["rules"]',
  ),
  "rules of a preset": shapeAt("lint", "local")(
    OBJECT_KIND,
    (rules) => ({ lint: { rules } }),
    '["rules"]',
  ),
  overrides: inLint(LIST_KIND, (overrides) => ({ lint: { overrides } }), '["overrides"]'),
  "an override": inLint(
    OBJECT_KIND,
    (override) => ({ lint: { overrides: [override] } }),
    '["overrides"][0]',
  ),
  "rules of an override": inLint(
    OBJECT_KIND,
    (rules) => ({ lint: { overrides: [{ files: ["src/**"], rules }] } }),
    '["overrides"][0]["rules"]',
  ),
  "files of an override": inLint(
    LIST_KIND,
    (files) => ({ lint: { overrides: [{ files, rules: {} }] } }),
    '["overrides"][0]["files"]',
  ),
  "banned dependencies and ignored ones": inFallow(
    LIST_KIND,
    (names) => ({ fallow: { bannedDependencies: names, ignoreDependencies: names } }),
    '["bannedDependencies"]',
    '["ignoreDependencies"]',
  ),
  "a banned dependency": inFallow(
    TEXT,
    (name) => ({ fallow: { bannedDependencies: [name] } }),
    '["bannedDependencies"][0]',
  ),
  "banned files": {
    ...NOWHERE,
    fitting: [OBJECT_KIND],
    partWith: (bannedFiles) => ({ bannedFiles }),
    toldOf: ({ text }) => [
      `${VOICES.direct}の bannedFiles の形が合わない`,
      `Expected ${OBJECT_KIND}, got ${text}`,
    ],
  },
  "globs of banned files": shapeAt("bannedFiles")(
    LIST_KIND,
    (files) => ({ bannedFiles: { files } }),
    '["files"]',
  ),
};

/** @hime5 vpa-presets.test.topics.configs */
const CONFIGS: Readonly<Record<Way, (part: unknown) => unknown>> = {
  direct: (part) => part,
  local: (part) => {
    const parts = Rec.fromIterableWith(["parts"], (name) => [name, part]);
    return { presets: { "local/own": definePreset({ reason: REASON, ...parts }) } };
  },
};

const messageOf = ([head = "", ...lines]: readonly string[]): string =>
  `プリセットから設定を組み立てられない（1 件）\n\n${Arr.join([`1. ${head}`, ...lines], "\n   ")}\n`;

const composedFrom = (
  catalog: Readonly<Record<string, Preset>>,
  configs: readonly unknown[],
): unknown => {
  const sources = pipe(
    configs,
    Arr.map((config) => ({ name: CONFIG, config })),
  );
  return Effect.suspend(() => composeFrom(catalog)(sources, Option.none())).pipe(
    Effect.match({
      onFailure: ({ message }): unknown => message,
      onSuccess: (settings): unknown => settings,
    }),
    Effect.catchCause((cause) => Effect.succeed(String(cause))),
    Effect.runSync,
  );
};

const valuesIn = (observations: readonly Observation[]): readonly unknown[] =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
  );

const placeOf = ({ place }: PlacedWriting): Place => PLACES[place] ?? NOWHERE;

const writingOf = ({ writing }: PlacedWriting): Writing =>
  WRITINGS[writing] ?? { kind: OTHER, value: writing, text: writing };

/** @hime5 vpa-presets.test.topics.named */
const NAMED = "what cannot be read is told with its place and what is written there, and only that";

oracleProperty({
  id: "vpa-presets.topics.shapes",
  owns: [
    "src/compose/sources.ts#misshapenIn",
    "src/compose/sources.ts#complaintsAt",
    "src/compose/sources.ts#readSources",
    "src/compose/section.ts#isRecord",
    "src/compose/topics.ts#misfitsAt",
    "src/compose/topics.ts#strayIn",
    "src/compose/problem.ts#misfit",
  ],
  law: {
    statement:
      "Where the composition reads an object, a list or a text and finds another kind of value, no settings come out, and the error names the place and what is written there. An empty config, presets and parts say nothing, and neither do undefined presets and parts.",
    authority: "libs/vpa-presets/skills/choose-presets/references/composition.md",
    limits: "The places and the values of this file, each pair alone.",
  },
  histories: Arr.cartesianWith(
    Rec.toEntries(PLACES),
    Rec.toEntries(WRITINGS),
    ([place, { fitting }], [writing, { kind }]) =>
      Arr.liftPredicate(() => !Arr.contains(fitting, kind))({ place, writing }),
  ).flat(),
  model: (pair) => {
    const told = placeOf(pair).toldOf(writingOf(pair));
    if (Arr.isReadonlyArrayEmpty(told)) {
      return {};
    }
    return messageOf(told);
  },
  driver: (pair, observe) => {
    const { way, partWith } = placeOf(pair);
    const { value } = writingOf(pair);
    const config = CONFIGS[way](partWith(value));
    observe(COMPOSED, composedFrom({}, [config]));
  },
  check: (_pair, observations, expected) =>
    differs(COMPOSED, NAMED, valuesIn(observations), [expected]) ?? pass,
  calibrations: [
    {
      name: "takes it for nothing",
      law: NAMED,
      history: { enumerated: 0 },
      driver: (_pair, observe): void => {
        observe(COMPOSED, {});
      },
    },
  ],
});

/** @hime5 vpa-presets.test.topics.empties */
const EMPTIES: Readonly<Record<string, EmptyLayer>> = {
  "a key": { path: "fallow", text: "{}", part: { fallow: {} } },
  rules: { path: "fallow › rules", text: "{}", part: { fallow: { rules: {} } } },
  "a list": {
    path: "fallow › ignoreDependencies",
    text: "[]",
    part: { fallow: { ignoreDependencies: [] } },
  },
  "a ban": {
    path: "fallow › bannedDependencies",
    text: "[]",
    part: { fallow: { bannedDependencies: [] } },
  },
  overrides: {
    path: "fallow",
    text: "{}",
    part: { fallow: { overrides: [] } },
    alone: { fallow: {} },
  },
  "an override": {
    path: "fallow › rules",
    text: "{}",
    part: { fallow: { overrides: [{ files: ["src/**"], rules: {} }] } },
    alone: { fallow: { rules: {} } },
  },
};

/** @hime5 vpa-presets.test.topics.base */
const BASE = {
  reason: "base",
  parts: {
    fallow: {
      rules: { "unused-exports": "error" },
      ignoreDependencies: ["left-pad"],
      bannedDependencies: ["lodash"],
    },
  },
};

const emptyOf = ({ empty }: Plan): EmptyLayer =>
  EMPTIES[empty] ?? { path: empty, text: empty, part: {} };

/** @hime5 vpa-presets.test.topics.told */
const TOLD = "a line without content is told to go where a preset writes";

oracleProperty({
  id: "vpa-presets.topics.empties",
  owns: [
    "src/compose/fields.ts#silentTopics",
    "src/compose/section.ts#opened",
    "src/compose/section.ts#isNothing",
  ],
  law: {
    statement:
      "A line of a repository without content fails as a line that changes nothing, when it stands beside what a preset writes in the same place. Where no preset writes, it comes out as it is written, except for an override, which has nothing to say without rules.",
    authority: "libs/vpa-presets/skills/choose-presets/references/composition.md",
    limits: "The empty values of this file, each alone, beside one preset or none.",
  },
  histories: Arr.cartesianWith(Rec.keys(EMPTIES), WAYS, (empty, way) => [
    { empty, way, isBeside: true },
    { empty, way, isBeside: false },
  ]).flat(),
  model: (plan) => {
    const { path, text, part, alone = part } = emptyOf(plan);
    const voice = VOICES[plan.way];
    if (plan.isBeside) {
      return messageOf([
        `${path} に、何も変えない行がある`,
        `${text} … ${voice}が求める`,
        `空か、もう同じ値に決まっているか、相手が求めていない。${voice}の行を消す`,
      ]);
    }
    return alone;
  },
  driver: (plan, observe) => {
    const config = CONFIGS[plan.way](emptyOf(plan).part);
    const beside = pipe(
      { presets: { base: true } },
      Arr.liftPredicate(() => plan.isBeside),
    );
    observe(COMPOSED, composedFrom({ base: definePreset(BASE) }, [...beside, config]));
  },
  check: (_plan, observations, expected) =>
    differs(COMPOSED, TOLD, valuesIn(observations), [expected]) ?? pass,
  calibrations: [
    {
      name: "drops it",
      law: TOLD,
      history: { enumerated: 0 },
      driver: (_plan, observe): void => {
        observe(COMPOSED, {});
      },
    },
  ],
});

/** @hime5 vpa-presets.test.topics.own-function */
const OWN_FUNCTION = "each rule keeps the function written for it";

const isAnswering = (rule: unknown): rule is () => unknown => Predicate.isFunction(rule);

const answersIn = (composed: unknown): unknown => {
  const { fallow } = recordOf(composed);
  const { rules } = recordOf(fallow);
  return pipe(
    recordOf(rules),
    Rec.filter(isAnswering),
    Rec.map((answer) => answer()),
  );
};

const answering =
  (answer: string): (() => string) =>
  () =>
    answer;

oracleProperty({
  id: "vpa-presets.topics.functions",
  owns: ["src/compose/topic.ts#groupsOf"],
  law: {
    statement:
      "Two functions are the same value only when they are one function, so two rules whose functions read alike but hold different values keep their own.",
    authority: "libs/vpa-presets/skills/choose-presets/references/composition.md",
    limits:
      "Two rules that one preset writes, with one function each, both made by one line of code.",
  },
  histories: [
    { first: "one", second: "other" },
    { first: "other", second: "one" },
  ],
  model: (answers) => answers,
  driver: (answers, observe) => {
    const rules = pipe(answers, Rec.map(answering));
    const base = definePreset({ reason: REASON, parts: { fallow: { rules } } });
    const composed = composedFrom({ base }, [{ presets: { base: true } }]);
    observe(COMPOSED, answersIn(composed));
  },
  check: (_answers, observations, expected) =>
    differs(COMPOSED, OWN_FUNCTION, valuesIn(observations), [expected]) ?? pass,
  calibrations: [
    {
      name: "gives both the first function",
      law: OWN_FUNCTION,
      history: { enumerated: 0 },
      driver: ({ first }, observe): void => {
        observe(COMPOSED, { first, second: first });
      },
    },
  ],
});
