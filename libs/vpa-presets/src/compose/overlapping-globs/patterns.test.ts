import { matcher } from "@r_masseater/quinvaro/glob";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { belowDirectory, inDirectory, isEverywhere, isGlob } from "./patterns.ts";

/** @hime5 vpa-presets.test.patterns.plan */
interface Plan {
  readonly folder: string;
  readonly name: string;
}

/** @hime5 vpa-presets.test.patterns.authority */
const AUTHORITY = "libs/vpa-presets/skills/choose-presets/references/composition.md";

/** @hime5 vpa-presets.test.patterns.judged */
const JUDGED = "judged";

/** @hime5 vpa-presets.test.patterns.usable */
const USABLE = "a glob is used only where every reader takes it in the same way";

/** @hime5 vpa-presets.test.patterns.placed */
const PLACED = "a glob selects the same files below its directory, and none outside";

/** @hime5 vpa-presets.test.patterns.alone */
const ALONE = "";

/** @hime5 vpa-presets.test.patterns.anything */
const ANYTHING = "**";

/** @hime5 vpa-presets.test.patterns.good-pieces */
const GOOD_PIECES = [ANYTHING, "*", "src", ".a", "a.b", "*.ts", "a*b", "a..b", "{a,b}", "{a,b/c}"];

/** @hime5 vpa-presets.test.patterns.bad-pieces */
const BAD_PIECES = [
  "",
  ".",
  "..",
  "a**",
  "!a",
  "a?",
  "[ab]",
  "(a)",
  "{a}",
  "{a",
  "a}",
  String.raw`a\b`,
  "{a,}",
  "{a,!b}",
  "{a,{b,..}}",
];

/** @hime5 vpa-presets.test.patterns.directory */
const DIRECTORY = "libs/a";

/** @hime5 vpa-presets.test.patterns.listed */
const LISTED = Arr.cartesianWith(
  ["", "src/", "libs/a/", "libs/a/src/", "libs/b/src/", "libs/a/libs/a/"],
  ["a.ts", "b.md"],
  (folder, name) => `${folder}${name}`,
);

const observed =
  <Of>(read: (plan: Of) => unknown) =>
  (plan: Of, observe: (checkpoint: string, value: unknown) => void): Promise<void> =>
    Effect.sync(() => read(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(JUDGED, value);
        }),
      ),
      Effect.runPromise,
    );

const valuesIn = (observations: readonly Observation[]): readonly unknown[] =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
  );

const plansOf = (folders: readonly string[], names: readonly string[]): readonly Plan[] =>
  Arr.cartesianWith(folders, names, (folder, name) => ({ folder, name }));

const joined = ({ folder, name }: Plan): string => {
  if (folder === ALONE) {
    return name;
  }
  return `${folder}/${name}`;
};

oracleProperty({
  id: "vpa-presets.patterns.usable",
  owns: ["src/compose/overlapping-globs/patterns.ts#isGlob"],
  law: {
    statement:
      "A glob is usable when it is `**` or holds a slash, and each of its segments has a name and no mark other than `*`, `**` as a whole segment and `{a,b}`.",
    authority: AUTHORITY,
    limits: "Globs of one or two segments, one of them out of 25.",
  },
  histories: plansOf([ALONE, "src", ANYTHING], [...GOOD_PIECES, ...BAD_PIECES]),
  model: ({ folder, name }) =>
    name === ANYTHING || (folder !== ALONE && Arr.contains(GOOD_PIECES, name)),
  driver: observed((plan: Plan) => isGlob(joined(plan))),
  check: (_plan, observations, expected) =>
    differs(JUDGED, USABLE, valuesIn(observations), [expected]) ?? pass,
  calibrations: [{ name: "takes every glob", law: USABLE, driver: observed(() => true) }],
});

const outside = ({ folder, name }: Plan): readonly string[] =>
  pipe(
    LISTED,
    Arr.filter((path) => {
      const start = inDirectory(folder, "");
      const isInside = Str.startsWith(start)(path);
      const below = Str.slice(start.length)(path);
      const isSelected = matcher([inDirectory(folder, name)])(path);
      return isSelected !== (isInside && matcher([name])(below));
    }),
  );

oracleProperty({
  id: "vpa-presets.patterns.placed",
  owns: [
    "src/compose/overlapping-globs/patterns.ts#inDirectory",
    "src/compose/overlapping-globs/patterns.ts#belowDirectory",
    "src/compose/overlapping-globs/patterns.ts#isEverywhere",
  ],
  law: {
    statement:
      "A glob placed in a directory selects a file below the directory when the glob itself selects the rest of its path, and no other file. Taking the directory off again gives the glob back. Only `**` at the root, without an exclusion, is everywhere.",
    authority: AUTHORITY,
    limits: "The root and one directory of two levels, and five globs.",
  },
  histories: plansOf(["", DIRECTORY], [ANYTHING, "**/*.ts", "src/**", "*/a.ts", "libs/**"]),
  model: ({ folder, name }) => ({
    glob: name,
    misplaced: [],
    everywhere: [folder === "" && name === ANYTHING, false],
  }),
  driver: observed((plan: Plan) => {
    const files = [inDirectory(plan.folder, plan.name)];
    return {
      glob: pipe(files, Arr.map(belowDirectory(plan.folder)), Arr.join("")),
      misplaced: outside(plan),
      everywhere: [
        isEverywhere({ files, excludeFiles: [] }),
        isEverywhere({ files, excludeFiles: ["src/**"] }),
      ],
    };
  }),
  check: (_plan, observations, expected) =>
    differs(JUDGED, PLACED, valuesIn(observations), [expected]) ?? pass,
  calibrations: [
    {
      name: "keeps no directory",
      law: PLACED,
      driver: observed(({ name }: Plan) => ({ glob: name, misplaced: [name], everywhere: [] })),
    },
  ],
});
