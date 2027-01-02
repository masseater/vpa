import { matcher } from "@r_masseater/quinvaro/glob";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Equal,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { array, constantFrom, record } from "fast-check";

import { overlapFinder } from "./overlaps.ts";
import type { Area } from "./patterns.ts";

/** @hime5 vpa-presets.test.overlaps.runs */
const RUNS = 100;

/** @hime5 vpa-presets.test.overlaps.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-presets.test.overlaps.most-globs */
const MOST_GLOBS = 2;

/** @hime5 vpa-presets.test.overlaps.most-areas */
const MOST_AREAS = 3;

/** @hime5 vpa-presets.test.overlaps.fewest-globs */
const FEWEST_GLOBS = 1;

/** @hime5 vpa-presets.test.overlaps.fewest-areas */
const FEWEST_AREAS = 1;

/** @hime5 vpa-presets.test.overlaps.most-excluded */
const MOST_EXCLUDED = 1;

/** @hime5 vpa-presets.test.overlaps.sample-size */
const SAMPLE_SIZE = 1;

/** @hime5 vpa-presets.test.overlaps.authority */
const AUTHORITY = "libs/vpa-presets/skills/choose-presets/references/composition.md";

/** @hime5 vpa-presets.test.overlaps.folders */
const FOLDERS = ["**", "*", "src", "x*", ".a", "{src,x}"];

/** @hime5 vpa-presets.test.overlaps.names */
const NAMES = ["**", "*", "*.ts", "a*", "*b*.ts", "a.ts", ".a", "{a,b.{x,ts}}", "*.{test,a}.ts"];

/** @hime5 vpa-presets.test.overlaps.globs */
const GLOBS = [
  "**",
  ...Arr.cartesianWith(
    [...FOLDERS, ...Arr.cartesianWith(FOLDERS, FOLDERS, (one, other) => `${one}/${other}`)],
    NAMES,
    (folder, name) => `${folder}/${name}`,
  ),
];

/** @hime5 vpa-presets.test.overlaps.listed */
const LISTED = Arr.cartesianWith(
  ["", "src/", "x/", "z/", "src/x/", "xy/src/", ".a/", "z/.a/", "src/src/z/"],
  ["a", ".a", "b.x", "a.ts", "b.ts", "ab.ts", "c.ts", "z", "c.test.ts", "b.a.ts"],
  (folder, name) => `${folder}${name}`,
);

/** @hime5 vpa-presets.test.overlaps.glob-arb */
const globArb = constantFrom(...GLOBS);

/** @hime5 vpa-presets.test.overlaps.area-arb */
const areaArb = record({
  files: array(globArb, { minLength: FEWEST_GLOBS, maxLength: MOST_GLOBS }),
  excludeFiles: array(globArb, { maxLength: MOST_EXCLUDED }),
});

/** @hime5 vpa-presets.test.overlaps.areas-arb */
const areasArb = array(areaArb, { minLength: FEWEST_AREAS, maxLength: MOST_AREAS });

/** @hime5 vpa-presets.test.overlaps.overlap */
const Overlap = Schema.Struct({
  covering: Schema.Finite.pipe(Schema.Array),
  example: Schema.String,
});

/** @hime5 vpa-presets.test.overlaps.seen */
const Seen = Schema.Struct({
  found: Overlap.pipe(Schema.Array),
  matched: Overlap.pipe(Schema.Array),
});

type SeenValue = typeof Seen.Type;

/** @hime5 vpa-presets.test.overlaps.combinations */
const COMBINATIONS = "combinations";

/** @hime5 vpa-presets.test.overlaps.each-named */
const EACH_NAMED = "each combination of areas that a file can be in is named once";

/** @hime5 vpa-presets.test.overlaps.true-example */
const TRUE_EXAMPLE = "the example is a file in exactly the areas of the combination";

/** @hime5 vpa-presets.test.overlaps.plain-example */
const PLAIN_EXAMPLE = "the example has a plain name where a plain name will do";

const coveringBy =
  (areas: readonly Area[]) =>
  (path: string): readonly number[] =>
    pipe(
      areas,
      Arr.flatMap(({ files, excludeFiles }, index) =>
        Arr.liftPredicate(() => matcher(files)(path) && !matcher(excludeFiles)(path))(index),
      ),
    );

const overlapsOf = overlapFinder();

const overlapsSeen = (areas: readonly Area[]): SeenValue => {
  const found = Option.getOrElse(overlapsOf(areas), () => []);
  const examples = pipe(
    found,
    Arr.map(({ example }) => example),
  );
  const matched = pipe(
    [...LISTED, ...examples],
    Arr.map((path) => ({ covering: coveringBy(areas)(path), example: path })),
  );
  return { found, matched };
};

const observed =
  <Of>(checkpoint: string, read: (plan: Of) => unknown) =>
  (plan: Of, observe: (checkpoint: string, value: unknown) => void): Promise<void> =>
    Effect.sync(() => read(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(checkpoint, value);
        }),
      ),
      Effect.runPromise,
    );

const seenIn = (observations: readonly Observation[]): SeenValue =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.findFirst(Schema.is(Seen)),
    Option.getOrElse(() => ({ found: [], matched: [{ covering: [], example: "nothing seen" }] })),
  );

const covered = (listed: readonly (typeof Overlap.Type)[]): readonly (readonly number[])[] =>
  pipe(
    listed,
    Arr.map(({ covering }) => covering),
    Arr.filter(Arr.isReadonlyArrayNonEmpty),
    Arr.dedupe,
  );

const isPlain = ({ example }: typeof Overlap.Type): boolean => {
  const name = Arr.lastNonEmpty(Str.split(example, "/"));
  return !(Str.startsWith(".")(name) || Str.includes("..")(name));
};

const needlesslyOdd = ({ found, matched }: SeenValue): readonly string[] =>
  pipe(
    found,
    Arr.filter(
      (overlap) =>
        !isPlain(overlap) &&
        pipe(
          matched,
          Arr.some((one) => isPlain(one) && Equal.equals(one.covering, overlap.covering)),
        ),
    ),
    Arr.map(({ example }) => example),
  );

const combinationText = (areas: readonly Area[]): readonly string[] =>
  pipe(
    areas,
    Arr.map(({ files, excludeFiles }) => `${Arr.join(files, " ")} - ${Arr.join(excludeFiles, "")}`),
  );

/** @hime5 vpa-presets.test.overlaps.states */
const STATES: Readonly<Record<string, readonly Area[]>> = {
  "an excluded part": [
    { files: ["src/**"], excludeFiles: ["src/a*"] },
    { files: ["**/a.ts"], excludeFiles: [] },
  ],
  "globs that share only a part": [
    { files: ["src/**/*.ts"], excludeFiles: [] },
    { files: ["**/x*/*b*.ts", "**/.a"], excludeFiles: [] },
  ],
  "a name with a dot only": [
    { files: ["**/.a"], excludeFiles: [] },
    { files: ["**"], excludeFiles: ["**/a*"] },
  ],
  "one glob in several areas": [
    { files: ["**/*.ts"], excludeFiles: [] },
    { files: ["**/*.ts"], excludeFiles: ["*/*.ts"] },
  ],
};

oracleProperty({
  id: "vpa-presets.overlaps.combinations",
  owns: [
    "src/compose/overlapping-globs/overlaps.ts#overlapFinder",
    "src/compose/overlapping-globs/overlaps.ts#pointsFrom",
    "src/compose/overlapping-globs/overlaps.ts#charsAfter",
    "src/compose/overlapping-globs/glob-states.ts#after",
    "src/compose/overlapping-globs/patterns.ts#patternsOf",
  ],
  law: {
    statement:
      "For a list of areas, the overlaps name each combination of areas that a file can be in, once, and nothing else. Each gives an example that the glob library of the linters puts into exactly these areas, with a name that neither starts with a dot nor holds two dots in a row where such a name exists.",
    authority: AUTHORITY,
    limits:
      "At most three areas of two globs and one excluded glob each. A combination counts as possible when one of 90 listed files shows it.",
  },
  histories: {
    arbitrary: areasArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(STATES),
    constructed: pipe(
      Rec.toEntries(STATES),
      Arr.map(([name, areas]) => ({
        name,
        enters: [name],
        build: (generated: readonly Area[]): readonly Area[] => [
          ...areas,
          ...Arr.take(generated, SAMPLE_SIZE),
        ],
      })),
    ),
  },
  reached: (areas) =>
    pipe(
      STATES,
      Rec.filter((wanted) =>
        Equal.equals(
          combinationText(wanted),
          pipe(areas, Arr.take(wanted.length), combinationText),
        ),
      ),
      Rec.keys,
    ),
  model: (_areas, observations) => pipe(seenIn(observations).matched, covered),
  driver: observed(COMBINATIONS, overlapsSeen),
  check: (_areas, observations, expected) => {
    const seen = seenIn(observations);
    const found = pipe(
      seen.found,
      Arr.map(({ covering }) => covering),
    );
    const examples = Arr.takeRight(seen.matched, seen.found.length);
    return (
      differs(COMBINATIONS, TRUE_EXAMPLE, seen.found, examples) ??
      differs(COMBINATIONS, EACH_NAMED, Arr.difference(expected, found), []) ??
      differs(COMBINATIONS, EACH_NAMED, found, Arr.dedupe(found)) ??
      differs(COMBINATIONS, PLAIN_EXAMPLE, needlesslyOdd(seen), []) ??
      pass
    );
  },
  calibrations: [
    {
      name: "loses the combinations",
      law: EACH_NAMED,
      history: { constructed: "an excluded part" },
      corrupt: (observations): readonly Observation[] => [
        { checkpoint: COMBINATIONS, value: { ...seenIn(observations), found: [] } },
      ],
    },
  ],
});
