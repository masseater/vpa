import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Equal,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { definePreset } from "#/define-preset.ts";
import type { Preset } from "#/define-preset.ts";

import { composeFrom } from "./compose.ts";

/** @hime5 vpa-presets.test.sources.part */
interface Part {
  readonly how: string;
  readonly mode: string;
}

/** @hime5 vpa-presets.test.sources.key-parts */
interface KeyParts {
  readonly isAsked: boolean;
  readonly first: Part;
  readonly second: Part;
  readonly third: string;
}

/** @hime5 vpa-presets.test.sources.plan */
interface Plan {
  readonly isWhole: boolean;
  readonly commitlint: KeyParts;
  readonly fallow: KeyParts;
  readonly gitHooks: KeyParts;
}

/** @hime5 vpa-presets.test.sources.lines */
const Lines = Schema.Array(Schema.String);

/** @hime5 vpa-presets.test.sources.seen */
const Seen = Schema.Struct({
  settings: Schema.Record(Schema.String, Schema.Unknown),
  failing: Lines,
  called: Lines,
});

/** @hime5 vpa-presets.test.sources.runs */
const RUNS = 300;

/** @hime5 vpa-presets.test.sources.lone-base */
const LONE_BASE = 1;

/** @hime5 vpa-presets.test.sources.single-mode */
const SINGLE_MODE = 1;

/** @hime5 vpa-presets.test.sources.fewest-speakers */
const FEWEST_SPEAKERS = 1;

/** @hime5 vpa-presets.test.sources.checkpoint */
const COMPOSED = "composed";

/** @hime5 vpa-presets.test.sources.keys */
const KEYS = ["commitlint", "fallow", "gitHooks"] as const;

/** @hime5 vpa-presets.test.sources.absent */
const ABSENT = "absent";

/** @hime5 vpa-presets.test.sources.plain */
const PLAIN = "plain";

/** @hime5 vpa-presets.test.sources.late */
const LATE = "late";

/** @hime5 vpa-presets.test.sources.promised */
const PROMISED = "promised";

/** @hime5 vpa-presets.test.sources.ways */
const WAYS = [ABSENT, PLAIN, LATE, PROMISED];

/** @hime5 vpa-presets.test.sources.modes */
const MODES = ["strict", "easy"];

/** @hime5 vpa-presets.test.sources.passed-key */
const PASSED = "staged";

/** @hime5 vpa-presets.test.sources.itself */
const ITSELF = "the function itself";

/** @hime5 vpa-presets.test.sources.head */
const HEAD = /^\d+\. (?<key>\w+) › mode が食い違う$/u;

/** @hime5 vpa-presets.test.sources.strict */
const STRICT: Part = { how: LATE, mode: "strict" };

/** @hime5 vpa-presets.test.sources.easy */
const EASY: Part = { how: PROMISED, mode: "easy" };

/** @hime5 vpa-presets.test.sources.agreeing */
const AGREEING: KeyParts = { isAsked: false, first: STRICT, second: STRICT, third: PLAIN };

/** @hime5 vpa-presets.test.sources.contradicting */
const CONTRADICTING: KeyParts = { isAsked: false, first: STRICT, second: EASY, third: ABSENT };

/** @hime5 vpa-presets.test.sources.unwritten */
const UNWRITTEN: KeyParts = {
  isAsked: false,
  first: { how: ABSENT, mode: "strict" },
  second: { how: ABSENT, mode: "strict" },
  third: ABSENT,
};

const asked = (parts: KeyParts): KeyParts => ({ ...parts, isAsked: true });

/** @hime5 vpa-presets.test.sources.scenes */
const SCENES: Readonly<Record<string, Plan>> = {
  "every key": {
    isWhole: true,
    commitlint: AGREEING,
    fallow: AGREEING,
    gitHooks: UNWRITTEN,
  },
  "one key": {
    isWhole: false,
    commitlint: AGREEING,
    fallow: asked(AGREEING),
    gitHooks: AGREEING,
  },
  "a key that nobody writes": {
    isWhole: false,
    commitlint: AGREEING,
    fallow: AGREEING,
    gitHooks: asked(UNWRITTEN),
  },
  "a contradiction in a key that was not asked for": {
    isWhole: false,
    commitlint: CONTRADICTING,
    fallow: asked(AGREEING),
    gitHooks: AGREEING,
  },
  "contradictions in two of the asked keys": {
    isWhole: false,
    commitlint: asked(AGREEING),
    fallow: asked(CONTRADICTING),
    gitHooks: asked(CONTRADICTING),
  },
  "contradictions in every key": {
    isWhole: true,
    commitlint: CONTRADICTING,
    fallow: CONTRADICTING,
    gitHooks: CONTRADICTING,
  },
};

/** @hime5 vpa-presets.test.sources.part-arb */
const partArb = record({ how: constantFrom(...WAYS), mode: constantFrom(...MODES) });

/** @hime5 vpa-presets.test.sources.key-arb */
const keyArb = record({
  isAsked: boolean(),
  first: partArb,
  second: partArb,
  third: constantFrom(...WAYS),
});

const voicesOf = ({ first, second, third }: KeyParts): readonly (readonly [string, string])[] => [
  ["first", first.how],
  ["second", second.how],
  ["third", third],
];

const speakingIn = (parts: KeyParts): readonly string[] =>
  pipe(
    voicesOf(parts),
    Arr.filter(([, how]) => how !== ABSENT),
    Arr.map(([name]) => name),
  );

const modesIn = ({ first, second }: KeyParts): readonly string[] =>
  pipe(
    [first, second],
    Arr.filter(({ how }) => how !== ABSENT),
    Arr.map(({ mode }) => mode),
    Arr.dedupe,
  );

const wantedIn = (plan: Plan): readonly (typeof KEYS)[number][] =>
  pipe(
    KEYS,
    Arr.filter((key) => plan.isWhole || plan[key].isAsked),
  );

const settingsFor = (parts: KeyParts): object => ({
  ...Rec.fromIterableWith(speakingIn(parts), (name) => [name, true]),
  ...Rec.fromIterableWith(modesIn(parts), (mode) => ["mode", mode]),
});

const expectedFrom = (plan: Plan): typeof Seen.Type => {
  const wanted = wantedIn(plan);
  const failing = pipe(
    wanted,
    Arr.filter((key) => modesIn(plan[key]).length > SINGLE_MODE),
  );
  const settled = pipe(
    wanted,
    Arr.filter(
      (key) => Arr.isReadonlyArrayEmpty(failing) && speakingIn(plan[key]).length >= FEWEST_SPEAKERS,
    ),
  );
  const passed = Arr.liftPredicate(() => plan.isWhole && Arr.isReadonlyArrayEmpty(failing))(PASSED);
  return {
    settings: {
      ...Rec.fromIterableWith(settled, (key) => [key, settingsFor(plan[key])]),
      ...Rec.fromIterableWith(passed, (key) => [key, ITSELF]),
    },
    failing,
    called: pipe(
      wanted,
      Arr.flatMap((key) =>
        pipe(
          voicesOf(plan[key]),
          Arr.filter(([, how]) => Arr.contains([LATE, PROMISED], how)),
          Arr.map(([name]) => `${key} of ${name}`),
        ),
      ),
    ),
  };
};

const partFor =
  (note: () => void) =>
  (how: string, value: object): unknown => {
    const built = (): object => {
      note();
      return value;
    };
    const parts: Readonly<Record<string, unknown>> = {
      [PLAIN]: value,
      [LATE]: built,
      [PROMISED]: () => Effect.runPromise(Effect.sync(built)),
    };
    return parts[how];
  };

const present = (parts: object): object => pipe({ ...parts }, Rec.filter(Predicate.isNotUndefined));

const shownIn = (settings: object, passed: unknown): Readonly<Record<string, unknown>> =>
  pipe(
    { ...settings },
    Rec.map((value: unknown) => {
      if (value === passed) {
        return ITSELF;
      }
      return value;
    }),
  );

const failingIn = (message: string): readonly string[] =>
  pipe(
    Str.split(message, "\n"),
    Arr.map((line) => pipe(line, Str.match(HEAD))),
    Arr.getSomes,
    Arr.map(([, key = ""]) => key),
  );

const composedOf = Effect.fn(function* composedOf(plan: Plan): Effect.fn.Return<typeof Seen.Type> {
  const called: string[] = [];
  const noting = (label: string) => (): void => {
    called.push(label);
  };
  const presetBy = (name: Exclude<keyof KeyParts, "isAsked" | "third">): Preset => {
    const parts = Rec.fromIterableWith(KEYS, (key) => {
      const { how, mode } = plan[key][name];
      return [key, partFor(noting(`${key} of ${name}`))(how, { mode, [name]: true })];
    });
    return definePreset({ reason: name, parts: present(parts) });
  };
  const third = Rec.fromIterableWith(KEYS, (key) => [
    key,
    partFor(noting(`${key} of third`))(plan[key].third, { third: true }),
  ]);
  const passed = noting("the function of the repository");
  const presets = {
    first: true,
    second: true,
    "local/third": definePreset({ reason: "third", parts: present(third) }),
  };
  const composeWith = composeFrom({ first: presetBy("first"), second: presetBy("second") });
  const keys = Option.liftPredicate(wantedIn(plan), () => !plan.isWhole);
  return yield* composeWith([{ name: "root", config: { [PASSED]: passed, presets } }], keys).pipe(
    Effect.match({
      onFailure: ({ message }) => ({ settings: {}, failing: failingIn(message), called }),
      onSuccess: (settings) => ({ settings: shownIn(settings, passed), failing: [], called }),
    }),
  );
});

const seenIn = (observations: readonly Observation[]): typeof Seen.Type =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.findFirst(Schema.is(Seen)),
    Option.getOrElse(() => ({ settings: {}, failing: ["nothing seen"], called: [] })),
  );

/** @hime5 vpa-presets.test.sources.same-values */
const SAME_VALUES =
  "each asked key has the value of the whole composition, and no other key comes out";

/** @hime5 vpa-presets.test.sources.same-errors */
const SAME_ERRORS = "the errors are those of the asked keys, in the order of the whole composition";

/** @hime5 vpa-presets.test.sources.called-once */
const CALLED_ONCE = "each late part of an asked key is built once, and no other function is called";

oracleProperty({
  id: "vpa-presets.sources.keys",
  owns: ["src/compose/sources.ts#builtSections", "src/compose/section.ts#opened"],
  law: {
    statement:
      "For a list of asked keys, the settings hold exactly these of them that somebody writes, each with the value that it has when every key is asked for. A part that a preset writes as a function is built once, also when it gives a promise, and only when its key is asked for; a function that a repository writes itself is handed on without a call. Contradictions in asked keys come out together, sorted by key; those in other keys do not come out.",
    authority: "libs/vpa-presets/README.md, Core Concepts",
    limits: "Two presets of the catalog and one of the repository over three keys without rules.",
  },
  histories: {
    arbitrary: record({ isWhole: boolean(), commitlint: keyArb, fallow: keyArb, gitHooks: keyArb }),
    runs: RUNS,
    fixedSeeds: [RUNS],
    bases: LONE_BASE,
    states: Rec.keys(SCENES),
    constructed: pipe(
      Rec.toEntries(SCENES),
      Arr.map(([name, plan]) => ({ name, enters: [name], build: (): Plan => plan })),
    ),
  },
  reached: (plan) =>
    pipe(
      SCENES,
      Rec.filter((scene) => Equal.equals(scene, plan)),
      Rec.keys,
    ),
  model: expectedFrom,
  driver: (plan, observe) =>
    composedOf(plan).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((seen) =>
        Effect.sync(() => {
          observe(COMPOSED, seen);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) => {
    const { settings, failing, called } = seenIn(observations);
    const sorted = Arr.sortBy(Str.Order);
    return (
      differs(COMPOSED, SAME_VALUES, settings, expected.settings) ??
      differs(COMPOSED, SAME_ERRORS, failing, expected.failing) ??
      differs(COMPOSED, CALLED_ONCE, sorted(called), sorted(expected.called)) ??
      pass
    );
  },
  calibrations: [
    {
      name: "gives a key that was not asked for",
      law: SAME_VALUES,
      history: { constructed: "a key that nobody writes" },
      corrupt: (): readonly Observation[] => [
        { checkpoint: COMPOSED, value: { settings: { fallow: {} }, failing: [], called: [] } },
      ],
    },
    {
      name: "keeps silent about the second contradiction",
      law: SAME_ERRORS,
      history: { constructed: "contradictions in two of the asked keys" },
      corrupt: (observations): readonly Observation[] => [
        { checkpoint: COMPOSED, value: { ...seenIn(observations), failing: ["fallow"] } },
      ],
    },
    {
      name: "builds a part of another key",
      law: CALLED_ONCE,
      history: { constructed: "one key" },
      corrupt: (observations): readonly Observation[] => [
        { checkpoint: COMPOSED, value: { ...seenIn(observations), called: ["gitHooks of first"] } },
      ],
    },
  ],
});
