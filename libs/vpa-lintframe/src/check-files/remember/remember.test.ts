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
  Struct,
  pipe,
} from "effect";
import { array, constantFrom, record } from "fast-check";

import { checkRemembering, isLeftToLint } from "./remember.ts";
import { ruleSetOf } from "./rule-set.ts";

/** @hime5 vpa-lintframe.test.remember.rule */
type Rule = Readonly<{ meta: Readonly<{ readsOtherFiles: boolean }> }>;

type Checking = Parameters<typeof checkRemembering<Rule, never, never>>[0];

type Target = Checking["targets"][number];

type Active = Target["ruleSet"]["whole"]["rules"][number];

/** @hime5 vpa-lintframe.test.remember.memory */
type Memory = Option.Option.Value<Target["memory"]>;

/** @hime5 vpa-lintframe.test.remember.finding */
type Finding = Effect.Success<ReturnType<Checking["lint"]>>["findings"][number];

/** @hime5 vpa-lintframe.test.remember.files */
const FILES = ["here", "there"] as const;

type FileName = (typeof FILES)[number];

/** @hime5 vpa-lintframe.test.remember.written */
interface Written {
  readonly content: string;
  readonly rules: string;
  readonly naming: string;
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
type Kept = HashMap.HashMap<string, readonly [key: string, memory: Memory]>;

/** @hime5 vpa-lintframe.test.remember.keeps */
type Keeps = (memory: Memory) => Memory;

/** @hime5 vpa-lintframe.test.remember.observe */
type Observe = (checkpoint: string, value: unknown) => void;

/** @hime5 vpa-lintframe.test.remember.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.remember.no-options */
const NO_OPTIONS = 0;

/** @hime5 vpa-lintframe.test.remember.no-reads */
const NO_READS = 0;

/** @hime5 vpa-lintframe.test.remember.world-step */
const WORLD_STEP = 1;

/** @hime5 vpa-lintframe.test.remember.regression-seed */
const REGRESSION_SEED = 1;

/** @hime5 vpa-lintframe.test.remember.single-rule */
const SINGLE_RULE = 1;

/** @hime5 vpa-lintframe.test.remember.unedited-step */
const UNEDITED_STEP = 1;

/** @hime5 vpa-lintframe.test.remember.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REGRESSION_SEED];

/** @hime5 vpa-lintframe.test.remember.longest */
const LONGEST = 6;

/** @hime5 vpa-lintframe.test.remember.authority */
const AUTHORITY = "libs/vpa-lintframe/AGENTS.md: keep the cache without a switch to turn it off";

/** @hime5 vpa-lintframe.test.remember.limits */
const LIMITS =
  "Two files, a rule that depends on its own file only, a rule that reads the other file and may report on it, and a linter that reports files it cannot read, directives without use and a file it was not given. The linter may name what it read for a file when the check of this file reports on nothing else and no other check reports on it.";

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

/** @hime5 vpa-lintframe.test.remember.names-its-reads */
const NAMES_ITS_READS = "names its reads";

/** @hime5 vpa-lintframe.test.remember.hides-its-reads */
const HIDES_ITS_READS = "hides its reads";

/** @hime5 vpa-lintframe.test.remember.namings */
const NAMINGS = [HIDES_ITS_READS, NAMES_ITS_READS];

/** @hime5 vpa-lintframe.test.remember.changes-under-a-named-one */
const CHANGES_UNDER_A_NAMED_ONE = "a file changes that a named one read";

/** @hime5 vpa-lintframe.test.remember.named-after-a-part */
const NAMED_AFTER_A_PART = "names its reads after a part of its check";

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

const heldAs = (written: Written): string => `${stateOf(written)}, ${written.naming}`;

/** @hime5 vpa-lintframe.test.remember.states */
const STATES: readonly Written[] = pipe(
  NAMINGS,
  Arr.flatMap((naming) =>
    Arr.cartesianWith(CONTENTS, RULE_SETS, (content, rules) => ({ content, rules, naming })),
  ),
);

/** @hime5 vpa-lintframe.test.remember.written-arb */
const writtenArb = record({
  content: constantFrom(...CONTENTS),
  rules: constantFrom(...RULE_SETS),
  naming: constantFrom(...NAMINGS),
});

/** @hime5 vpa-lintframe.test.remember.world-arb */
const worldArb = record({ here: writtenArb, there: writtenArb });

/** @hime5 vpa-lintframe.test.remember.step-arb */
const stepArb = record({
  file: constantFrom(...FILES),
  change: constantFrom(NOTHING, ...CONTENTS, ...RULE_SETS, ...NAMINGS),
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
  if (Arr.contains(NAMINGS, change)) {
    return { ...world, [file]: { ...world[file], naming: change } };
  }
  return world;
};

const worldsOf = (history: History): readonly World[] =>
  Arr.scan(history.steps, history.start, changed);

const heldStates = (history: History): readonly string[] => {
  const worlds = worldsOf(history);
  return pipe(
    Arr.zip(worlds, Arr.drop(worlds, WORLD_STEP)),
    Arr.flatMap(([before, after]) =>
      pipe(
        FILES,
        Arr.filter((file) => heldAs(before[file]) === heldAs(after[file])),
        Arr.map((file) => heldAs(after[file])),
      ),
    ),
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

const placesOn = (world: World, file: FileName): readonly string[] =>
  pipe(
    lintOne({ world, file, ran: rulesOf(world[file]) }),
    Arr.map((found) => found.file),
  );

const isNamed = (world: World, file: FileName): boolean =>
  world[file].naming === NAMES_ITS_READS &&
  pipe(
    placesOn(world, file),
    Arr.every((place) => place === file),
  ) &&
  !Arr.contains(placesOn(world, besideOf(file)), file);

const readsAround = (ran: readonly string[], file: FileName): readonly string[] =>
  pipe(
    Option.liftPredicate(besideOf(file), () => Arr.contains(ran, AROUND)),
    Option.toArray,
  );

const readsNamed = ({
  world,
  file,
  ran,
}: Reading): Option.Option<readonly [string, readonly string[]]> =>
  pipe(
    Option.some([file, readsAround(ran, file)] as const),
    Option.filter(() => Arr.isReadonlyArrayNonEmpty(ran) && isNamed(world, file)),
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
    const findings = pipe(readings, Arr.flatMap(lintOne));
    const reads = new Map(pipe(readings, Arr.map(readsNamed), Arr.getSomes));
    return Ref.update(ranSoFar, Arr.appendAll(ran)).pipe(Effect.as({ findings, reads }));
  };

const keyIn = (world: World, file: FileName, { reads }: Memory): string =>
  pipe(
    FILES,
    Arr.filter((other) => Option.exists(reads, Arr.contains<string>(other))),
    Arr.map((other) => world[other].content),
    Arr.prepend(stateOf(world[file])),
    Arr.join("\n"),
  );

const areUnread = (options: object): options is never => Struct.keys(options).length === NO_OPTIONS;

const activeAs = (id: string): Option.Option<Active> =>
  pipe(
    Option.liftPredicate({}, areUnread),
    Option.map((options) => ({
      id,
      options,
      rule: { meta: { readsOtherFiles: id === AROUND } },
    })),
  );

const targetIn =
  (world: World, kept: Kept) =>
  (file: FileName): Target => {
    const rules = pipe(rulesOf(world[file]), Arr.map(activeAs), Arr.getSomes);
    const memory = pipe(
      HashMap.get(kept, file),
      Option.filter(([key, learned]) => key === keyIn(world, file, learned)),
      Option.map(([, learned]) => learned),
    );
    const ruleSet = ruleSetOf({ rules, written: world[file].rules });
    return { path: file, ruleSet, memory };
  };

const keptFrom = (world: World, learned: ReadonlyMap<string, Memory>, keeps: Keeps): Kept =>
  pipe(
    FILES,
    Arr.map((file) =>
      pipe(
        Option.fromUndefinedOr(learned.get(file)),
        Option.map(keeps),
        Option.map((memory) => [file, [keyIn(world, file, memory), memory]] as const),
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
        const targets = pipe(FILES, Arr.map(targetIn(world, held)));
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

const withoutLinterFindings: Keeps = ({ findings, reads }) => ({
  findings: pipe(findings, Option.map(Arr.filter(isOfARule))),
  reads,
});

const withoutReadFiles: Keeps = ({ findings, reads }) => ({
  findings,
  reads: pipe(reads, Option.map(Arr.take(NO_READS))),
});

const isPartlyLinted = (world: World, file: FileName): boolean =>
  world[file].naming === HIDES_ITS_READS && rulesOf(world[file]).length > SINGLE_RULE;

const isNamedAfterAPart = (worlds: readonly World[]): boolean =>
  pipe(
    Arr.zip(worlds, Arr.drop(worlds, WORLD_STEP)),
    Arr.zip(Arr.drop(worlds, WORLD_STEP + WORLD_STEP)),
    Arr.some(([[before, between], after]) =>
      pipe(
        FILES,
        Arr.some(
          (file) =>
            isPartlyLinted(before, file) &&
            isNamed(between, file) &&
            stateOf(before[file]) === stateOf(between[file]) &&
            heldAs(between[file]) === heldAs(after[file]),
        ),
      ),
    ),
  );

const isChangedUnderANamedOne = (worlds: readonly World[]): boolean =>
  pipe(
    Arr.zip(worlds, Arr.drop(worlds, WORLD_STEP)),
    Arr.some(([before, after]) =>
      pipe(
        FILES,
        Arr.some(
          (file) =>
            isNamed(before, file) &&
            Arr.contains(rulesOf(before[file]), AROUND) &&
            stateOf(before[file]) === stateOf(after[file]) &&
            before[besideOf(file)].content !== after[besideOf(file)].content,
        ),
      ),
    ),
  );

const reachedIn = (history: History): readonly string[] => {
  const worlds = worldsOf(history);
  const others = pipe(
    [
      [CHANGES_UNDER_A_NAMED_ONE, isChangedUnderANamedOne(worlds)],
      [NAMED_AFTER_A_PART, isNamedAfterAPart(worlds)],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
  return Arr.dedupe([...heldStates(history), ...others]);
};

oracleProperty({
  id: "vpa-lintframe.remember.same-findings",
  owns: ["src/check-files/remember/remember.ts#checkRemembering"],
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
    states: [...pipe(STATES, Arr.map(heldAs)), CHANGES_UNDER_A_NAMED_ONE, NAMED_AFTER_A_PART],
    constructed: [
      ...pipe(
        STATES,
        Arr.map((state) => ({
          name: `keeps ${heldAs(state)}`,
          enters: [heldAs(state)],
          build: ({ start, steps }: History): History => ({
            start: { ...start, here: state },
            steps: [NO_EDIT, ...Arr.take(steps, LONGEST - UNEDITED_STEP)],
          }),
        })),
      ),
      {
        name: CHANGES_UNDER_A_NAMED_ONE,
        enters: [CHANGES_UNDER_A_NAMED_ONE],
        build: (): History => ({
          start: {
            here: { content: "clean", rules: AROUND, naming: NAMES_ITS_READS },
            there: { content: "clean", rules: ALONE, naming: HIDES_ITS_READS },
          },
          steps: [{ file: "there", change: BREAKS_ALONE }],
        }),
      },
      ...pipe(
        [BREAKS_ALONE, DISABLES_ALONE],
        Arr.map((content) => ({
          name: `${NAMED_AFTER_A_PART}, ${content}`,
          enters: [NAMED_AFTER_A_PART],
          build: (): History => ({
            start: {
              here: { content, rules: `${ALONE} ${AROUND}`, naming: HIDES_ITS_READS },
              there: { content: "clean", rules: ALONE, naming: HIDES_ITS_READS },
            },
            steps: [{ file: "here", change: NAMES_ITS_READS }, NO_EDIT],
          }),
        })),
      ),
    ],
  },
  reached: reachedIn,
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
      history: { constructed: `keeps ${UNREADABLE} under ${ALONE}, ${HIDES_ITS_READS}` },
      driver: checkedEach(withoutLinterFindings),
    },
    {
      name: "forgets what was read for a file",
      law: SAME_FINDINGS,
      history: { constructed: CHANGES_UNDER_A_NAMED_ONE },
      driver: checkedEach(withoutReadFiles),
    },
  ],
});

const reportsOfItsOwn = (world: World, file: FileName): boolean =>
  pipe(
    [rulesOf(world[file]), [AROUND]],
    Arr.flatMap((ran) => lintOne({ world, file, ran })),
    Arr.some(Predicate.not(isOfARule)),
  );

const rulesAgain = (world: World, file: FileName): readonly string[] => {
  const rules = rulesOf(world[file]);
  if (
    pipe(
      FILES,
      Arr.some((one) => world[one].content === NAMES_A_STRANGER),
    )
  ) {
    return rules;
  }
  if (isNamed(world, file)) {
    return [];
  }
  return pipe(
    rules,
    Arr.filter((rule) => rule === AROUND || reportsOfItsOwn(world, file)),
    Arr.filter(() => Arr.contains(rules, AROUND)),
  );
};

const ranAgain = (world: World): readonly string[] =>
  pipe(
    FILES,
    Arr.flatMap((file) => ranTexts({ world, file, ran: rulesAgain(world, file) })),
    Arr.sortWith((text) => text, Order.String),
  );

oracleProperty({
  id: "vpa-lintframe.remember.little-work",
  owns: [
    "src/check-files/remember/remember.ts#checkRemembering",
    "src/check-files/remember/rule-set.ts#ruleSetOf",
  ],
  law: {
    statement:
      "A check repeated without an edit runs no rule on a file for which the linter named what it read. On the other files it runs the rules that read other files, and beside them the rules that read their own file only where the linter reports something of its own. It runs every rule on every file when the linter reports a file it was not given. From the next check on, no rule runs twice on a file.",
    authority: AUTHORITY,
    limits: LIMITS,
  },
  histories: { arbitrary: worldArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  resolve: (start): History => ({ start, steps: [NO_EDIT, NO_EDIT] }),
  model: ({ start }) => ({ second: ranAgain(start), third: ranAgain(start) }),
  driver: checkedEach((memory) => memory),
  check: (_history, observations, expected) => {
    const [, second = [], third = []] = pipe(
      checksIn(observations),
      Arr.map(({ ran }) =>
        pipe(
          ran,
          Arr.sortWith((text) => text, Order.String),
        ),
      ),
    );
    const again = { second: Arr.dedupe(second), third };
    return differs(CHECK, LITTLE_WORK, again, expected) ?? pass;
  },
  calibrations: [
    {
      name: "remembers nothing",
      law: LITTLE_WORK,
      driver: checkedEach(() => ({ findings: Option.none(), reads: Option.none() })),
    },
  ],
});

oracleProperty({
  id: "vpa-lintframe.remember.known-work",
  owns: ["src/check-files/remember/remember.ts#isLeftToLint"],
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
