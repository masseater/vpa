import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Cause,
  Context,
  Effect,
  Layer,
  Path,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { array, constantFrom, record, uniqueArray } from "fast-check";

import { readsIn } from "./reads.ts";

/** @hime5 vpa-lintframe.test.reads.named */
interface Named {
  readonly file: string;
  readonly given: readonly string[];
}

/** @hime5 vpa-lintframe.test.reads.answer */
interface Answer {
  readonly files: readonly string[];
  readonly foundOn: readonly string[];
  readonly named: readonly Named[];
}

/** @hime5 vpa-lintframe.test.reads.outcome */
interface Outcome {
  readonly failure: string;
  readonly reads: Readonly<Record<string, readonly string[]>>;
}

/** @hime5 vpa-lintframe.test.reads.root */
const ROOT = "/repo";

/** @hime5 vpa-lintframe.test.reads.files */
const FILES = ["a.md", "docs/b.md", "docs/c.md"];

/** @hime5 vpa-lintframe.test.reads.place-of */
const PLACE_OF: Readonly<Record<string, string>> = {
  "a.md": "a.md",
  "./a.md": "a.md",
  "/repo/a.md": "a.md",
  "docs/../docs/b.md": "docs/b.md",
  "/repo/docs/b.md": "docs/b.md",
  "gone.md": "gone.md",
  docs: "docs",
  "docs/": "docs",
  "": "",
  ".": "",
  "/repo": "",
  "../other/x.md": "../other/x.md",
  "/other/x.md": "../other/x.md",
};

/** @hime5 vpa-lintframe.test.reads.failure */
const FAILURE = "failure";

/** @hime5 vpa-lintframe.test.reads.reads */
const READS = "reads";

/** @hime5 vpa-lintframe.test.reads.kept-law */
const KEPT_LAW = "every named place is kept, written from the root";

/** @hime5 vpa-lintframe.test.reads.refused-law */
const REFUSED_LAW = "a file that was not handed over cannot be named";

/** @hime5 vpa-lintframe.test.reads.unasked */
const UNASKED = "names a file it was not given";

/** @hime5 vpa-lintframe.test.reads.outside */
const OUTSIDE = "reports on a file it was not given";

/** @hime5 vpa-lintframe.test.reads.itself */
const ITSELF = "names the file itself";

/** @hime5 vpa-lintframe.test.reads.twice */
const TWICE = "names a place in two ways";

/** @hime5 vpa-lintframe.test.reads.runs */
const RUNS = 200;

/** @hime5 vpa-lintframe.test.reads.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.reads.most-places */
const MOST_PLACES = 6;

/** @hime5 vpa-lintframe.test.reads.file-arb */
const fileArb = constantFrom(...FILES);

/** @hime5 vpa-lintframe.test.reads.place-arb */
const placeArb = constantFrom(...Rec.keys(PLACE_OF));

/** @hime5 vpa-lintframe.test.reads.named-arb */
const namedArb = record({
  file: fileArb,
  given: array(placeArb, { maxLength: MOST_PLACES }),
});

/** @hime5 vpa-lintframe.test.reads.answer-arb */
const answerArb = record({
  files: uniqueArray(fileArb),
  foundOn: array(fileArb, { maxLength: FILES.length }),
  named: uniqueArray(namedArb, { selector: ({ file }) => file }),
});

const messageOf = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause);
  if (Predicate.isError(error)) {
    return error.message;
  }
  return String(error);
};

const isGiven =
  ({ files }: Answer) =>
  (file: string): boolean =>
    Arr.contains(files, file);

const unaskedIn = (answer: Answer): readonly string[] =>
  pipe(
    answer.named,
    Arr.map(({ file }) => file),
    Arr.filter((file) => !isGiven(answer)(file)),
  );

const resolved = ({ given }: Named): readonly string[] =>
  pipe(
    given,
    Arr.map((place) => Rec.get(PLACE_OF, place)),
    Arr.getSomes,
  );

const placesOf = (named: Named): readonly string[] =>
  pipe(
    resolved(named),
    Arr.filter((place) => place !== named.file),
    Arr.dedupe,
    Arr.sortBy(Str.Order),
  );

const expectedOf = (answer: Answer): Outcome => {
  const unasked = unaskedIn(answer);
  if (Arr.isReadonlyArrayNonEmpty(unasked)) {
    const lines = pipe(
      unasked,
      Arr.map((file) => `\n  ${file}`),
    );
    return {
      failure: `lint が、検査を頼んでいないファイルを reads に入れた${Arr.join(lines, "")}`,
      reads: {},
    };
  }
  if (!pipe(answer.foundOn, Arr.every(isGiven(answer)))) {
    return { failure: "", reads: {} };
  }
  return {
    failure: "",
    reads: pipe(
      answer.named,
      Arr.map((named) => [named.file, placesOf(named)] as const),
      Rec.fromEntries,
    ),
  };
};

const namesItself = (named: Named): boolean => Arr.contains(resolved(named), named.file);

const namesTwice = (named: Named): boolean =>
  Arr.dedupe(resolved(named)).length < Arr.dedupe(named.given).length;

const reached = (answer: Answer): readonly string[] => {
  const isAllGiven = pipe(answer.foundOn, Arr.every(isGiven(answer)));
  const isAnswered = isAllGiven && Arr.isReadonlyArrayEmpty(unaskedIn(answer));
  return pipe(
    [
      [UNASKED, Arr.isReadonlyArrayNonEmpty(unaskedIn(answer))],
      [OUTSIDE, !isAllGiven],
      [ITSELF, isAnswered && pipe(answer.named, Arr.some(namesItself))],
      [TWICE, isAnswered && pipe(answer.named, Arr.some(namesTwice))],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

oracleProperty({
  id: "vpa-lintframe.reads",
  owns: ["src/lint-file/reads.ts#readsIn"],
  law: {
    statement:
      "Each file that the linter names is kept with every place it named for the file, each once, relative to the root and with the root itself as the empty text, but without the file itself. A linter that names a file it was not given fails and is told which. When the linter reports on a file it was not given, nothing that it names is kept.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Cache",
    limits: "Three files and the ways to write a place that the table lists, on POSIX paths.",
  },
  histories: {
    arbitrary: answerArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [UNASKED, OUTSIDE, ITSELF, TWICE],
    constructed: [
      {
        name: UNASKED,
        enters: [UNASKED],
        build: (): Answer => ({
          files: ["a.md"],
          foundOn: [],
          named: [
            { file: "docs/b.md", given: [] },
            { file: "a.md", given: ["docs"] },
            { file: "docs/c.md", given: ["a.md"] },
          ],
        }),
      },
      {
        name: OUTSIDE,
        enters: [OUTSIDE],
        build: (): Answer => ({
          files: ["a.md"],
          foundOn: ["a.md", "docs/b.md"],
          named: [{ file: "a.md", given: ["docs/"] }],
        }),
      },
      {
        name: ITSELF,
        enters: [ITSELF, TWICE],
        build: (): Answer => ({
          files: ["a.md", "docs/b.md"],
          foundOn: ["a.md"],
          named: [
            { file: "a.md", given: ["docs", "./a.md", "/repo", "docs/", "/other/x.md"] },
            { file: "docs/b.md", given: [] },
          ],
        }),
      },
    ],
  },
  reached,
  model: expectedOf,
  driver: (answer, observe) =>
    Effect.gen(function* drive() {
      const services = yield* Layer.build(Path.layer);
      const reads = pipe(
        answer.named,
        Arr.map(({ file, given }) => [file, given] as const),
        Rec.fromEntries,
      );
      const findings = pipe(
        answer.foundOn,
        Arr.map((file) => ({ rule: "notes/one", file, message: "found" })),
      );
      const kept = yield* readsIn({
        root: ROOT,
        files: answer.files,
        linted: { findings, reads },
      }).pipe(Effect.provideService(Path.Path, Context.get(services, Path.Path)));
      const sorted = pipe(Rec.fromEntries(kept), Rec.map(Arr.sortBy(Str.Order)));
      return { failure: "", reads: sorted };
    }).pipe(
      Effect.scoped,
      Effect.catchCause((cause) => Effect.succeed({ failure: messageOf(cause), reads: {} })),
      Effect.flatMap(({ failure, reads }) =>
        Effect.sync(() => {
          observe(FAILURE, failure);
          observe(READS, reads);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_answer, observations, expected) => {
    const at = (name: string): readonly unknown[] =>
      pipe(
        observations,
        Arr.filter(({ checkpoint }) => checkpoint === name),
        Arr.map(({ value }) => value),
      );
    return (
      differs(FAILURE, REFUSED_LAW, at(FAILURE), [expected.failure]) ??
      differs(READS, KEPT_LAW, at(READS), [expected.reads]) ??
      pass
    );
  },
  calibrations: [
    {
      name: "lets a strange file pass",
      law: REFUSED_LAW,
      history: { constructed: UNASKED },
      corrupt: (): readonly Observation[] => [
        { checkpoint: FAILURE, value: "" },
        { checkpoint: READS, value: {} },
      ],
    },
    {
      name: "keeps the places as they were written",
      law: KEPT_LAW,
      history: { constructed: ITSELF },
      corrupt: (): readonly Observation[] => [
        { checkpoint: FAILURE, value: "" },
        { checkpoint: READS, value: { "a.md": ["docs", "./a.md"], "docs/b.md": [] } },
      ],
    },
  ],
});
