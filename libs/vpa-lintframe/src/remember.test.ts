import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  HashMap,
  Option,
  Order,
  Predicate,
  Ref,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { array, constantFrom, record } from "fast-check";

import { checkRemembering, isLeftToLint } from "./remember.ts";
import { ruleSetOf } from "./rule-set.ts";

/** @hime5 vpa-lintframe.test.remember.rule */
type Rule = Readonly<{ meta: Readonly<{ readsOtherFiles: boolean }> }>;

type Checking = Parameters<typeof checkRemembering<Rule, never, never>>[0];

type Target = Checking["targets"][number];

/** @hime5 vpa-lintframe.test.remember.memory */
type Memory = Option.Option.Value<Target["memory"]>;

/** @hime5 vpa-lintframe.test.remember.finding */
type Finding = Effect.Success<ReturnType<Checking["lint"]>>[number];

/** @hime5 vpa-lintframe.test.remember.files */
const FILES = ["here", "there"] as const;

type FileName = (typeof FILES)[number];

/** @hime5 vpa-lintframe.test.remember.written */
interface Written {
  readonly content: string;
  readonly rules: string;
}

/** @hime5 vpa-lintframe.test.remember.world */
type World = Readonly<Record<FileName, Written>>;

/** @hime5 vpa-lintframe.test.remember.step */
interface Step {
  readonly file: FileName;
  readonly change: string;
}

/** @hime5 vpa-lintframe.test.remember.history */
interface History {
  readonly start: World;
  readonly steps: readonly Step[];
}

/** @hime5 vpa-lintframe.test.remember.reading */
interface Reading {
  readonly world: World;
  readonly file: FileName;
  readonly ran: readonly string[];
}

/** @hime5 vpa-lintframe.test.remember.kept */
type Kept = HashMap.HashMap<string, readonly [state: string, memory: Memory]>;

/** @hime5 vpa-lintframe.test.remember.keeps */
type Keeps = (memory: Memory) => Memory;

/** @hime5 vpa-lintframe.test.remember.observe */
type Observe = (checkpoint: string, value: unknown) => void;

/** @hime5 vpa-lintframe.test.remember.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.remember.one */
const ONE = 1;

/** @hime5 vpa-lintframe.test.remember.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 vpa-lintframe.test.remember.longest */
const LONGEST = 6;

/** @hime5 vpa-lintframe.test.remember.authority */
const AUTHORITY = "libs/vpa-lintframe/AGENTS.md: keep the cache without a switch to turn it off";

/** @hime5 vpa-lintframe.test.remember.limits */
const LIMITS =
  "Two files, a rule that depends on its own file only, a rule that reads the other file and may report on it, and a linter that reports files it cannot read, directives without use and a file it was not given.";

/** @hime5 vpa-lintframe.test.remember.same-findings */
const SAME_FINDINGS = "remembering changes no finding";

/** @hime5 vpa-lintframe.test.remember.little-work */
const LITTLE_WORK = "a repeated check runs few rules";

/** @hime5 vpa-lintframe.test.remember.known-work */
const KNOWN_WORK = "a check knows beforehand whether it runs a rule";

/** @hime5 vpa-lintframe.test.remember.check */
const CHECK = "check";

/** @hime5 vpa-lintframe.test.remember.alone */
const ALONE = "rules/alone";

/** @hime5 vpa-lintframe.test.remember.around */
const AROUND = "rules/around";

/** @hime5 vpa-lintframe.test.remember.unreadable */
const UNREADABLE = "unreadable";

/** @hime5 vpa-lintframe.test.remember.disables-alone */
const DISABLES_ALONE = `disables ${ALONE}`;

/** @hime5 vpa-lintframe.test.remember.names-a-stranger */
const NAMES_A_STRANGER = "names a stranger";

/** @hime5 vpa-lintframe.test.remember.breaks-alone */
const BREAKS_ALONE = "breaks alone";

/** @hime5 vpa-lintframe.test.remember.contents */
const CONTENTS = [
  "clean",
  BREAKS_ALONE,
  DISABLES_ALONE,
  UNREADABLE,
  `disables ${AROUND}`,
  NAMES_A_STRANGER,
];

/** @hime5 vpa-lintframe.test.remember.rule-sets */
const RULE_SETS = [ALONE, AROUND, `${ALONE} ${AROUND}`];

/** @hime5 vpa-lintframe.test.remember.nothing */
const NOTHING = "nothing";

/** @hime5 vpa-lintframe.test.remember.no-edit */
const NO_EDIT: Step = { file: "here", change: NOTHING };

/** @hime5 vpa-lintframe.test.remember.checked */
const Checked = Schema.Struct({
  found: Schema.String.pipe(Schema.Array),
  ran: Schema.String.pipe(Schema.Array),
  isLeft: Schema.Boolean,
});

const stateOf = ({ content, rules }: Written): string => `${content} under ${rules}`;

/** @hime5 vpa-lintframe.test.remember.states */
const STATES: readonly Written[] = Arr.cartesianWith(CONTENTS, RULE_SETS, (content, rules) => ({
  content,
  rules,
}));

/** @hime5 vpa-lintframe.test.remember.written-arb */
const writtenArb = record({
  content: constantFrom(...CONTENTS),
  rules: constantFrom(...RULE_SETS),
});

/** @hime5 vpa-lintframe.test.remember.world-arb */
const worldArb = record({ here: writtenArb, there: writtenArb });

/** @hime5 vpa-lintframe.test.remember.step-arb */
const stepArb = record({
  file: constantFrom(...FILES),
  change: constantFrom(NOTHING, ...CONTENTS, ...RULE_SETS),
});

/** @hime5 vpa-lintframe.test.remember.history-arb */
const historyArb = record({
  start: worldArb,
  steps: array(stepArb, { maxLength: LONGEST }),
});

const changed = (world: World, { file, change }: Step): World => {
  if (Arr.contains(CONTENTS, change)) {
    return { ...world, [file]: { ...world[file], content: change } };
  }
  if (Arr.contains(RULE_SETS, change)) {
    return { ...world, [file]: { ...world[file], rules: change } };
  }
  return world;
};

const worldsOf = (history: History): readonly World[] =>
  Arr.scan(history.steps, history.start, changed);

const heldStates = (history: History): readonly string[] => {
  const worlds = worldsOf(history);
  return pipe(
    Arr.zip(worlds, Arr.drop(worlds, ONE)),
    Arr.flatMap(([before, after]) =>
      pipe(
        FILES,
        Arr.filter((file) => stateOf(before[file]) === stateOf(after[file])),
        Arr.map((file) => stateOf(after[file])),
      ),
    ),
    Arr.dedupe,
  );
};

const foundWhen = (isFound: boolean, file: string, rule: string): readonly Finding[] => {
  if (isFound) {
    return [{ file, rule, message: rule }];
  }
  return [];
};

const isOfARule = ({ rule }: Finding): boolean => Str.startsWith("rules/")(rule);

const besideOf = (file: FileName): FileName =>
  pipe(
    FILES,
    Arr.findFirst((other) => other !== file),
    Option.getOrElse(() => file),
  );

const brokenIn = ({ world, file, ran }: Reading): readonly Finding[] => {
  const beside = besideOf(file);
  const { content } = world[beside];
  const isAlone = Arr.contains([BREAKS_ALONE, DISABLES_ALONE], world[file].content);
  const isAround = Arr.contains(ran, AROUND);
  return [
    ...foundWhen(isAlone && Arr.contains(ran, ALONE), file, ALONE),
    ...foundWhen(isAround && Arr.contains([BREAKS_ALONE, UNREADABLE], content), file, AROUND),
    ...foundWhen(isAround && content === DISABLES_ALONE, beside, AROUND),
  ];
};

const readIn = (reading: Reading): readonly Finding[] => {
  const { content } = reading.world[reading.file];
  const broken = brokenIn(reading);
  const isDisabled = ({ file, rule }: Finding): boolean =>
    file === reading.file && content === `disables ${rule}`;
  const isUnused = Str.startsWith("disables")(content) && !pipe(broken, Arr.some(isDisabled));
  return [
    ...pipe(broken, Arr.filter(Predicate.not(isDisabled))),
    ...foundWhen(isUnused, reading.file, "linter/unused"),
    ...foundWhen(content === NAMES_A_STRANGER, "stranger", "linter/note"),
  ];
};

const lintOne = (reading: Reading): readonly Finding[] => {
  if (Arr.isReadonlyArrayEmpty(reading.ran)) {
    return [];
  }
  if (reading.world[reading.file].content === UNREADABLE) {
    return foundWhen(true, reading.file, "linter/unreadable");
  }
  return readIn(reading);
};

const rulesOf = ({ rules }: Written): readonly string[] => Str.split(rules, " ");

const textsOf = (findings: readonly Finding[]): readonly string[] =>
  pipe(
    findings,
    Arr.map(({ file, rule }) => `${file} ${rule}`),
    Arr.sortWith((text) => text, Order.String),
  );

const lintedWhole = (world: World): readonly string[] =>
  pipe(
    FILES,
    Arr.flatMap((file) => lintOne({ world, file, ran: rulesOf(world[file]) })),
    textsOf,
  );

const readingsOf =
  (world: World) =>
  (planned: Parameters<Checking["lint"]>[0]): readonly Reading[] =>
    pipe(
      FILES,
      Arr.flatMap((file) =>
        pipe(
          planned,
          Arr.filter(({ path }) => path === file),
          Arr.map(({ rules }) => ({
            world,
            file,
            ran: pipe(
              rules,
              Arr.map(({ id }) => id),
            ),
          })),
        ),
      ),
    );

const ranTexts = ({ file, ran }: Reading): readonly string[] =>
  pipe(
    ran,
    Arr.map((rule) => `${file} ${rule}`),
  );

const lintIn =
  (world: World, ranSoFar: Ref.Ref<readonly string[]>): Checking["lint"] =>
  (planned) => {
    const readings = readingsOf(world)(planned);
    const ran = pipe(readings, Arr.flatMap(ranTexts));
    const found = pipe(readings, Arr.flatMap(lintOne));
    return Ref.update(ranSoFar, Arr.appendAll(ran)).pipe(Effect.as(found));
  };

const targetIn =
  (world: World, kept: Kept) =>
  (file: FileName): Effect.Effect<Target> => {
    const rules = pipe(
      rulesOf(world[file]),
      Arr.map((id) => ({ id, options: {}, rule: { meta: { readsOtherFiles: id === AROUND } } })),
    );
    const memory = pipe(
      HashMap.get(kept, file),
      Option.filter(([state]) => state === stateOf(world[file])),
      Option.map(([, learned]) => learned),
    );
    return ruleSetOf(rules).pipe(Effect.map((ruleSet) => ({ path: file, ruleSet, memory })));
  };

const keptFrom = (world: World, learned: ReadonlyMap<string, Memory>, keeps: Keeps): Kept =>
  pipe(
    FILES,
    Arr.map((file) =>
      pipe(
        Option.fromUndefinedOr(learned.get(file)),
        Option.map((memory) => [file, [stateOf(world[file]), keeps(memory)]] as const),
      ),
    ),
    Arr.getSomes,
    HashMap.fromIterable,
  );

const checkedEach =
  (keeps: Keeps) =>
  (history: History, observe: Observe): Promise<void> =>
    Effect.gen(function* checkEach() {
      const kept = yield* Ref.make<Kept>(HashMap.empty());
      for (const world of worldsOf(history)) {
        const held = yield* Ref.get(kept);
        const targets = yield* Effect.forEach(FILES, targetIn(world, held), { concurrency: 1 });
        const ran = yield* Ref.make<readonly string[]>([]);
        const isLeft = pipe(targets, Arr.some(isLeftToLint));
        const checking = checkRemembering({ targets, lint: lintIn(world, ran) });
        const { findings, learned } = yield* checking;
        observe(CHECK, { found: textsOf(findings), ran: yield* Ref.get(ran), isLeft });
        yield* Ref.update(kept, HashMap.union(keptFrom(world, learned, keeps)));
      }
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          observe("failure", String(cause));
        }),
      ),
      Effect.runPromise,
    );

const checksIn = (observations: readonly Observation[]): readonly (typeof Checked.Type)[] =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.filter(Schema.is(Checked)),
  );

const withoutLinterFindings: Keeps = ({ findings }) => ({
  findings: pipe(findings, Option.map(Arr.filter(isOfARule))),
});

oracleProperty({
  id: "vpa-lintframe.remember.same-findings",
  owns: ["src/remember.ts#checkRemembering"],
  law: {
    statement:
      "For every sequence of edits and rule changes with a check after each, a check that recalls what earlier checks learned returns the findings of linting every file with all its rules.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: {
    arbitrary: historyArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: pipe(STATES, Arr.map(stateOf)),
    constructed: pipe(
      STATES,
      Arr.map((state) => ({
        name: `keeps ${stateOf(state)}`,
        enters: [stateOf(state)],
        build: ({ start, steps }: History): History => ({
          start: { ...start, here: state },
          steps: [NO_EDIT, ...Arr.take(steps, LONGEST - ONE)],
        }),
      })),
    ),
  },
  reached: heldStates,
  model: (history) => pipe(worldsOf(history), Arr.map(lintedWhole)),
  driver: checkedEach((memory) => memory),
  check: (_history, observations, expected) => {
    const found = pipe(
      checksIn(observations),
      Arr.map((checked) => checked.found),
    );
    return differs(CHECK, SAME_FINDINGS, found, expected) ?? pass;
  },
  calibrations: [
    {
      name: "forgets what the linter reports of its own",
      law: SAME_FINDINGS,
      history: { constructed: `keeps ${UNREADABLE} under ${ALONE}` },
      driver: checkedEach(withoutLinterFindings),
    },
  ],
});

const runsAlone = (world: World, file: FileName): boolean =>
  Arr.contains(rulesOf(world[file]), ALONE);

const reportsOfItsOwn = (world: World, file: FileName): boolean =>
  pipe(
    [rulesOf(world[file]), [AROUND]],
    Arr.flatMap((ran) => lintOne({ world, file, ran })),
    Arr.some(Predicate.not(isOfARule)),
  );

const ranAgain = (world: World): readonly string[] => {
  const isStranger = pipe(
    FILES,
    Arr.some((file) => world[file].content === NAMES_A_STRANGER),
  );
  const isMixed = (file: FileName): boolean => Arr.contains(rulesOf(world[file]), AROUND);
  return pipe(
    FILES,
    Arr.filter((file) => runsAlone(world, file)),
    Arr.filter((file) => isStranger || (isMixed(file) && reportsOfItsOwn(world, file))),
    Arr.map((file) => `${file} ${ALONE}`),
  );
};

oracleProperty({
  id: "vpa-lintframe.remember.little-work",
  owns: ["src/remember.ts#checkRemembering"],
  law: {
    statement:
      "A check repeated without an edit runs a rule that reads only its own file only on the files where the linter reports something of its own beside a rule that reads other files, or on every file when the linter reports a file it was not given.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: { arbitrary: worldArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  resolve: (start): History => ({ start, steps: [NO_EDIT] }),
  model: ({ start }) => ranAgain(start),
  driver: checkedEach((memory) => memory),
  check: (_history, observations, expected) => {
    const ran = pipe(
      Arr.last(checksIn(observations)),
      Option.map((checked) => checked.ran),
      Option.getOrElse((): readonly string[] => []),
      Arr.filter(Str.endsWith(ALONE)),
      Arr.sortWith((text) => text, Order.String),
    );
    return differs(CHECK, LITTLE_WORK, ran, expected) ?? pass;
  },
  calibrations: [
    {
      name: "remembers nothing",
      law: LITTLE_WORK,
      driver: checkedEach(() => ({ findings: Option.none() })),
    },
  ],
});

oracleProperty({
  id: "vpa-lintframe.remember.known-work",
  owns: ["src/remember.ts#isLeftToLint"],
  law: {
    statement:
      "For every check of every history, a target is left to lint beforehand if and only if the check runs a rule.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: { arbitrary: historyArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (_history, trace) =>
    pipe(
      checksIn(trace),
      Arr.map(({ ran }) => Arr.isReadonlyArrayNonEmpty(ran)),
    ),
  driver: checkedEach((memory) => memory),
  check: (_history, observations, expected) => {
    const left = pipe(
      checksIn(observations),
      Arr.map(({ isLeft }) => isLeft),
    );
    return differs(CHECK, KNOWN_WORK, left, expected) ?? pass;
  },
  calibrations: [
    {
      name: "takes every target for remembered",
      law: KNOWN_WORK,
      corrupt: (trace): readonly Observation[] =>
        pipe(
          checksIn(trace),
          Arr.map(({ found, ran }) => ({
            checkpoint: CHECK,
            value: { found, ran, isLeft: false },
          })),
        ),
    },
  ],
});
