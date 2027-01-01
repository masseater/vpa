import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Equal, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, constantFrom, record, uniqueArray } from "fast-check";

import { entryPointsOf } from "./entry-points.ts";
import type { Contents, EntryPoints } from "./entry-points.ts";

/** @hime5 vpa-attw.test.entry-points.entry */
interface Entry {
  readonly subpath: string;
  readonly endings: readonly string[];
}

/** @hime5 vpa-attw.test.entry-points.place */
interface Place {
  readonly directory: string;
  readonly ending: string;
}

/** @hime5 vpa-attw.test.entry-points.wildcards */
interface Wildcards {
  readonly targets: readonly Place[];
  readonly files: readonly Place[];
}

/** @hime5 vpa-attw.test.entry-points.offer */
interface Offer {
  readonly fields: readonly string[];
  readonly endings: readonly string[];
}

/** @hime5 vpa-attw.test.entry-points.runs */
const RUNS = 200;

/** @hime5 vpa-attw.test.entry-points.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-attw.test.entry-points.authority */
const AUTHORITY = "libs/vpa-attw/skills/check-package-types/SKILL.md, What is checked";

/** @hime5 vpa-attw.test.entry-points.seen */
const SEEN = "seen";

/** @hime5 vpa-attw.test.entry-points.script-endings */
const SCRIPT_ENDINGS = [".mjs", ".d.mts", ".js", ".ts"];

/** @hime5 vpa-attw.test.entry-points.other-endings */
const OTHER_ENDINGS = [".css", ".svg"];

/** @hime5 vpa-attw.test.entry-points.data-ending */
const DATA_ENDING = ".json";

/** @hime5 vpa-attw.test.entry-points.no-ending */
const NO_ENDING = "";

/** @hime5 vpa-attw.test.entry-points.ending-arb */
const endingArb = constantFrom(...SCRIPT_ENDINGS, ...OTHER_ENDINGS, DATA_ENDING, NO_ENDING);

const observing =
  <Given>(read: (given: Given) => unknown) =>
  (given: Given, observe: (checkpoint: string, value: unknown) => void): Promise<void> =>
    Effect.sync(() => read(given)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(SEEN, value);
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

const namesOf =
  <Given>(cases: Readonly<Record<string, Given>>) =>
  (given: Given): readonly string[] =>
    pipe(
      cases,
      Rec.filter((one) => Equal.equals(one, given)),
      Rec.keys,
    );

const constructed = <Given>(
  cases: Readonly<Record<string, Given>>,
): readonly { readonly name: string; readonly enters: string[]; readonly build: () => Given }[] =>
  pipe(
    Rec.toEntries(cases),
    Arr.map(([name, given]) => ({ name, enters: [name], build: (): Given => given })),
  );

const read = (manifest: Contents["manifest"], files: readonly string[] = []): EntryPoints =>
  entryPointsOf({ manifest, files });

const heldBy = ({ endings }: Entry): unknown => {
  const conditions = ["types", "import", "default"];
  const targets = pipe(
    endings,
    Arr.map((ending) => `./dist/x${ending}`),
  );
  const held = Rec.fromEntries(Arr.zip(conditions, targets));
  return Option.getOrNull(Option.liftPredicate(held, () => Arr.isArrayNonEmpty(targets)));
};

const withoutCodeOf = (entries: readonly Entry[]): readonly string[] =>
  read({
    exports: pipe(
      entries,
      Rec.fromIterableWith((entry): readonly [string, unknown] => [entry.subpath, heldBy(entry)]),
    ),
  }).withoutCode;

const expectedWithoutCode = (entries: readonly Entry[]): readonly string[] =>
  pipe(
    entries,
    Arr.filter(
      ({ endings }) =>
        Arr.isReadonlyArrayNonEmpty(endings) &&
        pipe(
          endings,
          Arr.every((ending) => Arr.contains(OTHER_ENDINGS, ending)),
        ),
    ),
    Arr.map(({ subpath }) => subpath),
  );

/** @hime5 vpa-attw.test.entry-points.entry-arb */
const entryArb = record({
  subpath: constantFrom(".", "./kit", "./logo"),
  endings: array(endingArb, { maxLength: 3 }),
});

/** @hime5 vpa-attw.test.entry-points.entry-cases */
const ENTRY_CASES: Readonly<Record<string, readonly Entry[]>> = {
  "a style sheet": [{ subpath: "./kit", endings: [".css"] }],
  "a style sheet beside a declaration": [{ subpath: "./kit", endings: [".d.mts", ".css"] }],
  "two files that are no code": [{ subpath: "./kit", endings: [".svg", ".css"] }],
  "a data file": [{ subpath: "./kit", endings: [DATA_ENDING] }],
  "a file without an extension": [{ subpath: "./kit", endings: [NO_ENDING] }],
  "an entry point that is closed": [{ subpath: "./kit", endings: [] }],
  "a style sheet after a script": [
    { subpath: ".", endings: [".mjs"] },
    { subpath: "./kit", endings: [".css"] },
  ],
};

/** @hime5 vpa-attw.test.entry-points.without-code-law */
const WITHOUT_CODE_LAW = "only an entry point whose files are all no code is left out";

oracleProperty({
  id: "vpa-attw.entry-points.without-code",
  owns: [
    "src/check-package/entry-points.ts#withoutCodeIn",
    "src/check-package/entry-points.ts#isWithoutCode",
    "src/check-package/entry-points.ts#isTyped",
  ],
  law: {
    statement:
      "An entry point is left out of the check when it names a file and every file that it names has an extension that is neither a script nor JSON.",
    authority: AUTHORITY,
    limits: "At most three entry points in exports, each with at most three conditions.",
  },
  histories: {
    arbitrary: uniqueArray(entryArb, { selector: ({ subpath }) => subpath, maxLength: 3 }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(ENTRY_CASES),
    constructed: constructed(ENTRY_CASES),
  },
  reached: namesOf(ENTRY_CASES),
  model: expectedWithoutCode,
  driver: observing(withoutCodeOf),
  check: (_given, observations, expected) =>
    differs(SEEN, WITHOUT_CODE_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "leaves out an entry point whose declaration exists",
      law: WITHOUT_CODE_LAW,
      history: { constructed: "a style sheet beside a declaration" },
      corrupt: (): readonly Observation[] => [{ checkpoint: SEEN, value: ["./kit"] }],
    },
  ],
});

/** @hime5 vpa-attw.test.entry-points.directory-arb */
const directoryArb = constantFrom("dist", "dist/parts", "lib");

/** @hime5 vpa-attw.test.entry-points.file-ending-arb */
const fileEndingArb = constantFrom(...SCRIPT_ENDINGS, ...OTHER_ENDINGS);

/** @hime5 vpa-attw.test.entry-points.file-arb */
const fileArb = record({ directory: directoryArb, ending: fileEndingArb });

/** @hime5 vpa-attw.test.entry-points.target-ending-arb */
const targetEndingArb = constantFrom(NO_ENDING, ...SCRIPT_ENDINGS, ...OTHER_ENDINGS);

/** @hime5 vpa-attw.test.entry-points.target-arb */
const targetArb = record({ directory: directoryArb, ending: targetEndingArb });

const wildcardsOf = ({ targets, files }: Wildcards): readonly string[] =>
  read(
    {
      exports: {
        ".": "./dist/one.mjs",
        "./*": pipe(
          targets,
          Arr.map(({ directory, ending }) => ({ default: `./${directory}/*${ending}` })),
        ),
      },
    },
    pipe(
      files,
      Arr.map(({ directory, ending }) => `${directory}/one${ending}`),
    ),
  ).wildcards;

const isReached =
  (file: Place) =>
  (target: Place): boolean => {
    const outer = Str.split(target.directory, "/");
    const inner = pipe(Str.split(file.directory, "/"), Arr.take(outer.length));
    return (
      Equal.equals(inner, outer) &&
      Arr.contains(SCRIPT_ENDINGS, file.ending) &&
      Arr.contains([file.ending, NO_ENDING], target.ending)
    );
  };

const expectedWildcards = ({ targets, files }: Wildcards): readonly string[] =>
  pipe(
    ["./*"],
    Arr.filter(() =>
      pipe(
        files,
        Arr.some((file) => pipe(targets, Arr.some(isReached(file)))),
      ),
    ),
  );

/** @hime5 vpa-attw.test.entry-points.script */
const SCRIPT: Place = { directory: "lib", ending: ".mjs" };

/** @hime5 vpa-attw.test.entry-points.wildcard-cases */
const WILDCARD_CASES: Readonly<Record<string, Wildcards>> = {
  "a script that the wildcard stands for": { targets: [SCRIPT], files: [SCRIPT] },
  "a script further down": {
    targets: [{ directory: "dist", ending: ".mjs" }],
    files: [{ directory: "dist/parts", ending: ".mjs" }],
  },
  "a script further up": {
    targets: [{ directory: "dist/parts", ending: ".mjs" }],
    files: [{ directory: "dist", ending: ".mjs" }],
  },
  "a script in another directory": {
    targets: [SCRIPT],
    files: [{ directory: "dist", ending: ".mjs" }],
  },
  "a script with another ending": {
    targets: [SCRIPT],
    files: [{ directory: "lib", ending: ".d.mts" }],
  },
  "a file that is no code": {
    targets: [{ directory: "lib", ending: NO_ENDING }],
    files: [{ directory: "lib", ending: ".css" }],
  },
  "a script that only the second target names": {
    targets: [{ directory: "dist", ending: ".d.mts" }, SCRIPT],
    files: [SCRIPT],
  },
};

/** @hime5 vpa-attw.test.entry-points.wildcard-law */
const WILDCARD_LAW = "an entry point with a wildcard is told when it stands for a script";

oracleProperty({
  id: "vpa-attw.entry-points.wildcards",
  owns: [
    "src/check-package/entry-points.ts#wildcardsIn",
    "src/check-package/entry-points.ts#isMatchedBy",
    "src/check-package/entry-points.ts#isCode",
    "src/check-package/entry-points.ts#WILDCARD",
    "src/check-package/entry-points.ts#TARGET_PREFIX",
  ],
  law: {
    statement:
      "An entry point with a wildcard is told when some text in place of the wildcard turns one of its targets into a script of the package, and an entry point without a wildcard never is.",
    authority: AUTHORITY,
    limits:
      "One entry point with a wildcard and at most three targets, and a package of at most three files in nested directories.",
  },
  histories: {
    arbitrary: record({
      targets: array(targetArb, { maxLength: 3 }),
      files: array(fileArb, { maxLength: 3 }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(WILDCARD_CASES),
    constructed: constructed(WILDCARD_CASES),
  },
  reached: namesOf(WILDCARD_CASES),
  model: expectedWildcards,
  driver: observing(wildcardsOf),
  check: (_given, observations, expected) =>
    differs(SEEN, WILDCARD_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "is silent about a wildcard that stands for a script",
      law: WILDCARD_LAW,
      history: { constructed: "a script that the wildcard stands for" },
      corrupt: (): readonly Observation[] => [{ checkpoint: SEEN, value: [] }],
    },
  ],
});

/** @hime5 vpa-attw.test.entry-points.entry-fields */
const ENTRY_FIELDS = ["exports", "main", "types", "typings"];

/** @hime5 vpa-attw.test.entry-points.field-arb */
const fieldArb = constantFrom("bin", ...ENTRY_FIELDS);

/** @hime5 vpa-attw.test.entry-points.held-ending-arb */
const heldEndingArb = constantFrom(...SCRIPT_ENDINGS, ...OTHER_ENDINGS, DATA_ENDING);

const offersNothing = ({ fields, endings }: Offer): readonly boolean[] => [
  read(
    pipe(
      ["name", ...fields],
      Rec.fromIterableWith((field): readonly [string, unknown] => [field, "./dist/x.mjs"]),
    ),
    pipe(
      endings,
      Arr.map((ending) => `dist/x${ending}`),
    ),
  ).offersNothing,
];

const expectedOffer = ({ fields, endings }: Offer): readonly boolean[] => {
  const hasEntry = Arr.isArrayNonEmpty(Arr.intersection(fields, ENTRY_FIELDS));
  const hasScript = Arr.isArrayNonEmpty(Arr.intersection(endings, SCRIPT_ENDINGS));
  return [!hasEntry && (Arr.contains(fields, "bin") || !hasScript)];
};

/** @hime5 vpa-attw.test.entry-points.offer-cases */
const OFFER_CASES: Readonly<Record<string, Offer>> = {
  "a command": { fields: ["bin"], endings: [".mjs"] },
  "a command that is a library too": { fields: ["bin", "exports"], endings: [".mjs"] },
  "a library that names no entry point": { fields: [], endings: [".mjs"] },
  "a package without scripts": { fields: [], endings: [".css", DATA_ENDING] },
  "a package without scripts that names an entry point": { fields: ["main"], endings: [".css"] },
  "a package that names only declarations": { fields: ["types"], endings: [] },
  "a package that names only typings": { fields: ["typings"], endings: [] },
};

/** @hime5 vpa-attw.test.entry-points.offer-law */
const OFFER_LAW = "a package offers nothing when it names no entry point and is no library";

oracleProperty({
  id: "vpa-attw.entry-points.offers-nothing",
  owns: [
    "src/check-package/entry-points.ts#entryPointsOf",
    "src/check-package/entry-points.ts#offersNothingIn",
    "src/check-package/entry-points.ts#ENTRY_FIELDS",
  ],
  law: {
    statement:
      "A package offers nothing to import when its manifest names no entry point and it is a command or holds no script.",
    authority: AUTHORITY,
    limits: "The fields exports, main, types, typings and bin, and at most three files.",
  },
  histories: {
    arbitrary: record({
      fields: uniqueArray(fieldArb, { maxLength: 3 }),
      endings: array(heldEndingArb, { maxLength: 3 }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(OFFER_CASES),
    constructed: constructed(OFFER_CASES),
  },
  reached: namesOf(OFFER_CASES),
  model: expectedOffer,
  driver: observing(offersNothing),
  check: (_given, observations, expected) =>
    differs(SEEN, OFFER_LAW, valueIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "takes a library that forgot its entry point for a command",
      law: OFFER_LAW,
      history: { constructed: "a library that names no entry point" },
      corrupt: (): readonly Observation[] => [{ checkpoint: SEEN, value: [true] }],
    },
  ],
});
