import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { constantFrom, uniqueArray } from "fast-check";

import { SettingsSchema } from "./settings.ts";

/** @hime5 vpa-commitlint.test.settings.runs */
const RUNS = 200;

/** @hime5 vpa-commitlint.test.settings.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-commitlint.test.settings.law */
const LAW = "ignores and a key unknown to commitlint are refused by name, and no other key is";

/** @hime5 vpa-commitlint.test.settings.answer */
const ANSWER = "answer";

/** @hime5 vpa-commitlint.test.settings.accepted */
const ACCEPTED = "accepted";

/** @hime5 vpa-commitlint.test.settings.known */
const KNOWN: readonly string[] = [
  "defaultIgnores",
  "extends",
  "formatter",
  "helpUrl",
  "parserPreset",
  "plugins",
  "prompt",
  "rules",
];

/** @hime5 vpa-commitlint.test.settings.misspelt */
const MISSPELT = ["ignore", "ignores", "rule", "extend", "plugin", "defaultIgnore", "$schema"];

/** @hime5 vpa-commitlint.test.settings.keys-arb */
const keysArb = uniqueArray(constantFrom(...KNOWN, ...MISSPELT));

const namedIn = (message: string): readonly string[] =>
  pipe(
    [...KNOWN, ...MISSPELT],
    Arr.filter((name) => Str.includes(`["${name}"]`)(message)),
  );

const answerTo = (keys: readonly string[]): Effect.Effect<unknown> =>
  Schema.decodeEffect(SettingsSchema)(Rec.fromIterableWith(keys, (key) => [key, {}])).pipe(
    Effect.match({ onFailure: ({ message }) => namedIn(message), onSuccess: () => ACCEPTED }),
  );

const valueIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.head,
    Option.getOrElse(() => "nothing observed"),
  );

oracleProperty({
  id: "vpa-commitlint.settings.known-keys",
  owns: [
    "src/settings.ts#SettingsSchema",
    "src/settings.ts#unknownIn",
    "src/settings.ts#KNOWN_KEYS",
  ],
  law: {
    statement:
      "The settings are refused exactly when they hold a key that the config of commitlint does not have or is ignores, and the refusal names exactly these keys.",
    authority: "libs/vpa/skills/add-tools/SKILL.md, Common Mistakes",
    limits: "The values are left to the config validator of commitlint.",
  },
  histories: { arbitrary: keysArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (keys: readonly string[]): unknown =>
    pipe(
      MISSPELT,
      Arr.filter((name) => Arr.contains(keys, name)),
      Arr.match({ onEmpty: () => ACCEPTED, onNonEmpty: (names) => names }),
    ),
  driver: (keys, observe) =>
    answerTo(keys).pipe(
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(ANSWER, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_keys, observations, expected) =>
    differs(ANSWER, LAW, valueIn(observations), expected) ?? pass,
});
