import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { constantFrom, record, uniqueArray } from "fast-check";

import { listedIn } from "./listed.ts";

type Entries = Parameters<typeof listedIn>[0];

type Entry = Entries[number];

/** @hime5 vpa-lintframe.test.listed.plan */
interface Plan {
  readonly one: readonly Entry[];
  readonly other: readonly Entry[];
}

/** @hime5 vpa-lintframe.test.listed.answer */
interface Answer {
  readonly kinds: Readonly<Record<string, string>>;
  readonly areAlike: Readonly<Record<string, boolean>>;
}

/** @hime5 vpa-lintframe.test.listed.paths */
const PATHS = ["a.md", "docs/a.md", "docs/deep/b.md", "docs-old/a.md", "docs/deep/c.md"];

/** @hime5 vpa-lintframe.test.listed.folders */
const FOLDERS = ["", "docs", "docs/deep", "docs-old", "docs/de", "gone"];

/** @hime5 vpa-lintframe.test.listed.places */
const PLACES = [...FOLDERS, ...PATHS];

/** @hime5 vpa-lintframe.test.listed.runs */
const RUNS = 200;

/** @hime5 vpa-lintframe.test.listed.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.listed.kind-law */
const KIND_LAW = "an entry is known by its path and has the kind that was listed";

/** @hime5 vpa-lintframe.test.listed.below-law */
const BELOW_LAW = "a folder looks the same exactly when the same entries lie below it";

/** @hime5 vpa-lintframe.test.listed.kinds-seen */
const KINDS_SEEN = "kinds";

/** @hime5 vpa-lintframe.test.listed.alike */
const ALIKE = "alike";

/** @hime5 vpa-lintframe.test.listed.unlisted */
const UNLISTED = "unlisted";

/** @hime5 vpa-lintframe.test.listed.moved */
const MOVED = "the same entries in another order";

/** @hime5 vpa-lintframe.test.listed.changed-kind */
const CHANGED_KIND = "an entry of another kind";

/** @hime5 vpa-lintframe.test.listed.changed-below-one */
const CHANGED_BELOW_ONE = "another entry below one folder and not below another";

/** @hime5 vpa-lintframe.test.listed.kind-arb */
const kindArb = constantFrom<Entry["kind"][]>("file", "link", "submodule");

/** @hime5 vpa-lintframe.test.listed.entry-arb */
const entryArb = record({ path: constantFrom(...PATHS), kind: kindArb });

/** @hime5 vpa-lintframe.test.listed.listing-arb */
const listingArb = uniqueArray(entryArb, { selector: ({ path }) => path });

/** @hime5 vpa-lintframe.test.listed.plan-arb */
const planArb = record({ one: listingArb, other: listingArb });

const isBelow =
  (folder: string) =>
  ({ path }: Entry): boolean =>
    folder === "" || Str.startsWith(`${folder}/`)(path);

const linesBelow = (entries: readonly Entry[], folder: string): readonly string[] =>
  pipe(
    entries,
    Arr.filter(isBelow(folder)),
    Arr.map(({ path, kind }) => `${path} is a ${kind}`),
    Arr.sortBy(Str.Order),
  );

const isAlikeIn =
  ({ one, other }: Plan) =>
  (folder: string): boolean =>
    Arr.join(linesBelow(one, folder), "\n") === Arr.join(linesBelow(other, folder), "\n");

const forEach = <Value>(
  places: readonly string[],
  answerFor: (place: string) => Value,
): Readonly<Record<string, Value>> =>
  pipe(
    places,
    Arr.map((place) => [place, answerFor(place)] as const),
    Rec.fromEntries,
  );

const expectedOf = (plan: Plan): Answer => ({
  kinds: forEach(PLACES, (place) =>
    pipe(
      plan.one,
      Arr.findFirst(({ path }) => path === place),
      Option.match({ onNone: () => UNLISTED, onSome: ({ kind }) => kind }),
    ),
  ),
  areAlike: forEach(PLACES, isAlikeIn(plan)),
});

const pathsOf = (entries: readonly Entry[]): readonly string[] =>
  pipe(
    entries,
    Arr.map(({ path }) => path),
  );

const reached = (plan: Plan): readonly string[] => {
  const isAlike = isAlikeIn(plan);
  const paths = pathsOf(plan.one);
  const others = pathsOf(plan.other);
  const hasSamePaths =
    Arr.join(Arr.sortBy(Str.Order)(paths), " ") === Arr.join(Arr.sortBy(Str.Order)(others), " ");
  return pipe(
    [
      [MOVED, isAlike("") && Arr.join(paths, " ") !== Arr.join(others, " ")],
      [CHANGED_KIND, hasSamePaths && !isAlike("")],
      [CHANGED_BELOW_ONE, !isAlike("docs") && isAlike("docs/deep")],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

/** @hime5 vpa-lintframe.test.listed.both */
const BOTH: readonly Entry[] = [
  { path: "docs/a.md", kind: "file" },
  { path: "docs/deep/b.md", kind: "file" },
];

oracleProperty({
  id: "vpa-lintframe.listed",
  owns: ["src/watch-files/listed.ts#listedIn"],
  law: {
    statement:
      "The listing of the repository tells the kind of each entry by its path. What it tells about a folder is the same for two listings exactly when they hold the same entries, with the same kinds, below this folder, in whatever order git lists them, and it tells nothing about a folder with nothing listed below.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Cache",
    limits: "Five entries in folders up to two deep.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [MOVED, CHANGED_KIND, CHANGED_BELOW_ONE],
    constructed: [
      {
        name: MOVED,
        enters: [MOVED],
        build: (): Plan => ({ one: BOTH, other: Arr.reverse(BOTH) }),
      },
      {
        name: CHANGED_KIND,
        enters: [CHANGED_KIND, CHANGED_BELOW_ONE],
        build: (): Plan => ({
          one: BOTH,
          other: [
            { path: "docs/a.md", kind: "link" },
            { path: "docs/deep/b.md", kind: "file" },
          ],
        }),
      },
    ],
  },
  reached,
  model: expectedOf,
  driver: ({ one, other }, observe) =>
    Effect.sync((): Answer => {
      const here = listedIn(one);
      const there = listedIn(other);
      const textAt = ({ below }: typeof here, place: string): string =>
        pipe(
          below(place),
          Option.getOrElse(() => UNLISTED),
        );
      return {
        kinds: forEach(PLACES, (place) =>
          pipe(
            here.kindOf(place),
            Option.getOrElse(() => UNLISTED),
          ),
        ),
        areAlike: forEach(PLACES, (place) => textAt(here, place) === textAt(there, place)),
      };
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.succeed({ kinds: { failure: String(cause) }, areAlike: {} }),
      ),
      Effect.flatMap(({ kinds, areAlike }) =>
        Effect.sync(() => {
          observe(KINDS_SEEN, kinds);
          observe(ALIKE, areAlike);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) => {
    const at = (name: string): readonly unknown[] =>
      pipe(
        observations,
        Arr.filter(({ checkpoint }) => checkpoint === name),
        Arr.map(({ value }) => value),
      );
    return (
      differs(KINDS_SEEN, KIND_LAW, at(KINDS_SEEN), [expected.kinds]) ??
      differs(ALIKE, BELOW_LAW, at(ALIKE), [expected.areAlike]) ??
      pass
    );
  },
  calibrations: [
    {
      name: "takes every folder for unchanged",
      law: BELOW_LAW,
      history: { constructed: CHANGED_KIND },
      corrupt: (observations): readonly Observation[] =>
        pipe(
          observations,
          Arr.map(({ checkpoint, value }) => {
            if (checkpoint === ALIKE) {
              return { checkpoint, value: forEach(PLACES, () => true) };
            }
            return { checkpoint, value };
          }),
        ),
    },
  ],
});
