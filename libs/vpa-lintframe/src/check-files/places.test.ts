import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { placesOf } from "./places.ts";

/** @hime5 vpa-lintframe.test.places.plan */
interface Plan {
  readonly asked: readonly string[];
  readonly places: readonly string[];
}

/** @hime5 vpa-lintframe.test.places.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.places.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.places.most-asked */
const MOST_ASKED = 3;

/** @hime5 vpa-lintframe.test.places.law */
const LAW = "a finding is kept when it lies on an asked file or on a folder around one";

/** @hime5 vpa-lintframe.test.places.kept */
const KEPT = "kept";

/** @hime5 vpa-lintframe.test.places.around */
const AROUND = "a folder around an asked file";

/** @hime5 vpa-lintframe.test.places.beside */
const BESIDE = "a folder whose name begins an asked file";

/** @hime5 vpa-lintframe.test.places.below */
const BELOW = "a file below the name of an asked file";

/** @hime5 vpa-lintframe.test.places.root */
const ROOT = "the root of the repository";

/** @hime5 vpa-lintframe.test.places.nothing-asked */
const NOTHING_ASKED = "no asked file";

/** @hime5 vpa-lintframe.test.places.root-names */
const ROOT_NAMES = ["", ".", "./", "/"];

/** @hime5 vpa-lintframe.test.places.files */
const FILES = ["a.md", "docs/a.md", "docs/deep/b.md", "docs-old/a.md", "src/a.md"];

/** @hime5 vpa-lintframe.test.places.places */
const PLACES = [
  ...FILES,
  ...ROOT_NAMES,
  "docs",
  "docs/",
  "doc",
  "docs/deep",
  "docs/deep/",
  "docs-old",
  "src",
  "a.md/b",
  "gone.md",
];

/** @hime5 vpa-lintframe.test.places.plan-arb */
const planArb = record({
  asked: array(constantFrom(...FILES), { maxLength: MOST_ASKED }),
  places: array(constantFrom(...PLACES), { maxLength: PLACES.length }),
});

const isRoot = (place: string): boolean => Arr.contains(ROOT_NAMES, place);

const insideOf = (place: string): string =>
  pipe(
    Option.liftPredicate(place, Str.endsWith("/")),
    Option.getOrElse(() => `${place}/`),
  );

const holds =
  (place: string) =>
  (file: string): boolean =>
    isRoot(place) || file === place || Str.startsWith(insideOf(place))(file);

const keptOf = ({ asked, places }: Plan): readonly string[] =>
  pipe(
    places,
    Arr.filter((place) => pipe(asked, Arr.some(holds(place)))),
  );

const reached = ({ asked, places }: Plan): readonly string[] => {
  const isAnyPair = (relates: (place: string, file: string) => boolean): boolean =>
    pipe(
      places,
      Arr.some((place) =>
        pipe(
          asked,
          Arr.some((file) => relates(place, file)),
        ),
      ),
    );
  return pipe(
    [
      [NOTHING_ASKED, Arr.isReadonlyArrayEmpty(asked)],
      [ROOT, isAnyPair(isRoot)],
      [AROUND, isAnyPair((place, file) => !isRoot(place) && place !== file && holds(place)(file))],
      [
        BESIDE,
        isAnyPair(
          (place, file) => !isRoot(place) && !holds(place)(file) && Str.startsWith(place)(file),
        ),
      ],
      [BELOW, isAnyPair((place, file) => Str.startsWith(`${file}/`)(place))],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

oracleProperty({
  id: "vpa-lintframe.places",
  owns: ["src/check-files/places.ts#placesOf"],
  law: {
    statement:
      "Of the places that a linter of the whole repository reports on, a check of some paths keeps the asked files themselves and every folder with an asked file inside it, the root of the repository included, whether the linter writes a slash behind a folder or not. It keeps no other place, and nothing when no file is asked for.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Files and scope",
    limits: "At most three asked files, in folders up to two deep.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [NOTHING_ASKED, ROOT, AROUND, BESIDE, BELOW],
    constructed: [
      {
        name: NOTHING_ASKED,
        enters: [NOTHING_ASKED],
        build: (generated: Plan): Plan => ({ ...generated, asked: [] }),
      },
      {
        name: "folders around, beside and below",
        enters: [ROOT, AROUND, BESIDE, BELOW],
        build: (): Plan => ({
          asked: ["docs/deep/b.md", "a.md"],
          places: ["docs", "docs/", "docs/deep/", "doc", "docs-old", "a.md/b", ".", ""],
        }),
      },
    ],
  },
  reached,
  model: keptOf,
  driver: ({ asked, places }, observe) =>
    Effect.sync(() => pipe(places, Arr.filter(placesOf(asked)))).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(KEPT, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(
      KEPT,
      LAW,
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
  calibrations: [
    {
      name: "keeps the asked files only",
      law: LAW,
      history: { constructed: "folders around, beside and below" },
      corrupt: (): readonly Observation[] => [{ checkpoint: KEPT, value: [] }],
    },
  ],
});
