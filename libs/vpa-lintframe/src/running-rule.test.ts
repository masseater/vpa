import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Exit, Option, String as Str, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { runningRule } from "./running-rule.ts";

type Place = Parameters<typeof runningRule>[0];

type ToolError = Effect.Error<ReturnType<ReturnType<typeof runningRule>>>;

/** @hime5 vpa-lintframe.test.running-rule.step */
interface Step {
  readonly id: string;
  readonly file: string;
  readonly does: string;
}

/** @hime5 vpa-lintframe.test.running-rule.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.running-rule.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.running-rule.most-steps */
const MOST_STEPS = 4;

/** @hime5 vpa-lintframe.test.running-rule.finds */
const FINDS = "finds";

/** @hime5 vpa-lintframe.test.running-rule.throws */
const THROWS = "throws";

/** @hime5 vpa-lintframe.test.running-rule.fails */
const FAILS = "fails";

/** @hime5 vpa-lintframe.test.running-rule.no-file */
const NO_FILE = "";

/** @hime5 vpa-lintframe.test.running-rule.reason */
const REASON = "the text has no heading";

/** @hime5 vpa-lintframe.test.running-rule.moved */
const MOVED = "a later rule or file that throws";

/** @hime5 vpa-lintframe.test.running-rule.whole */
const WHOLE = "a rule of the whole repository that throws";

/** @hime5 vpa-lintframe.test.running-rule.failed */
const FAILED = "an effect of a rule that fails";

/** @hime5 vpa-lintframe.test.running-rule.quiet */
const QUIET = "rules that all come to an end";

/** @hime5 vpa-lintframe.test.running-rule.law */
const LAW = "the failure names the rule and the file at which it ran";

/** @hime5 vpa-lintframe.test.running-rule.found-law */
const FOUND_LAW = "what the rules found passes unchanged";

/** @hime5 vpa-lintframe.test.running-rule.outcome */
const OUTCOME = "outcome";

/** @hime5 vpa-lintframe.test.running-rule.step-arb */
const stepArb = record({
  id: constantFrom("p/one", "p/two"),
  file: constantFrom("a.md", "docs/b.md", NO_FILE),
  does: constantFrom(FINDS, FINDS, THROWS, FAILS),
});

/** @hime5 vpa-lintframe.test.running-rule.plan */
type Plan = readonly Step[];

/** @hime5 vpa-lintframe.test.running-rule.plan-arb */
const planArb = array(stepArb, { maxLength: MOST_STEPS });

const withoutFile = (file: string): Option.Option<string> =>
  Option.liftPredicate(file, (name) => name !== NO_FILE);

const placeOf = ({ id, file }: Step): Place => ({
  id,
  file: Option.getOrUndefined(withoutFile(file)),
});

const firstOf = (plan: Plan, does: readonly string[]): Option.Option<Step> =>
  pipe(
    plan,
    Arr.findFirst((step) => Arr.contains(does, step.does)),
  );

const textAt = ({ id, file }: Step): string =>
  pipe(
    withoutFile(file),
    Option.match({
      onNone: () => `${id} が失敗した`,
      onSome: (name) => `${id} が ${name} で失敗した`,
    }),
  );

const reasonOf = ({ does }: Step): string => {
  if (does === THROWS) {
    return `Error: ${REASON}`;
  }
  return REASON;
};

const foundBy = (plan: Plan): readonly string[] =>
  pipe(
    plan,
    Arr.map(({ id, file }) => `${id} at ${file}`),
  );

const expectedOf = (plan: Plan): readonly string[] =>
  Option.match(firstOf(plan, [THROWS, FAILS]), {
    onNone: () => foundBy(plan),
    onSome: (step) => [`${textAt(step)}: ${reasonOf(step)}`],
  });

const reached = (plan: Plan): readonly string[] => {
  const failing = firstOf(plan, [THROWS, FAILS]);
  const isFirst = Option.exists(failing, (step) => Option.contains(Arr.head(plan), step));
  const isThrown = Option.exists(failing, ({ does }) => does === THROWS);
  return pipe(
    [
      [QUIET, Option.isNone(failing)],
      [FAILED, Option.exists(failing, ({ does }) => does === FAILS)],
      [MOVED, isThrown && !isFirst],
      [WHOLE, isThrown && Option.exists(failing, ({ file }) => file === NO_FILE)],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

const run = (step: Step): Effect.Effect<string, string> => {
  if (step.does === THROWS) {
    return Effect.sync(() => {
      throw new Error(REASON);
    });
  }
  if (step.does === FAILS) {
    return Effect.fail(REASON);
  }
  return Effect.succeed(`${step.id} at ${step.file}`);
};

const checkAll = (plan: Plan): Effect.Effect<readonly string[], ToolError> => {
  const place = { id: "no rule yet" };
  const steps = Effect.forEach(
    plan,
    (step) => {
      Object.assign(place, placeOf(step));
      return run(step);
    },
    { concurrency: 1 },
  );
  return steps.pipe(runningRule(place));
};

oracleProperty({
  id: "vpa-lintframe.running-rule",
  owns: ["src/running-rule.ts#runningRule", "src/running-rule.ts#ruleFailed"],
  law: {
    statement:
      "While no rule throws or fails, a linter gets what its rules found. When one does, the check fails with the id of the rule, the file it was reading if the place names one, and the reason. The place is read when the failure happens, so a linter that runs many rules over a file moves one place along instead of wrapping each call.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, Running rules",
    limits: "At most four calls in a row, two rules and two files.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [QUIET, FAILED, MOVED, WHOLE],
    constructed: [
      {
        name: QUIET,
        enters: [QUIET],
        build: (): Plan => [
          { id: "p/one", file: "a.md", does: FINDS },
          { id: "p/two", file: NO_FILE, does: FINDS },
        ],
      },
      {
        name: FAILED,
        enters: [FAILED],
        build: (): Plan => [{ id: "p/one", file: "a.md", does: FAILS }],
      },
      {
        name: MOVED,
        enters: [MOVED],
        build: (): Plan => [
          { id: "p/one", file: "a.md", does: FINDS },
          { id: "p/two", file: "docs/b.md", does: THROWS },
        ],
      },
      {
        name: WHOLE,
        enters: [WHOLE],
        build: (): Plan => [{ id: "p/one", file: NO_FILE, does: THROWS }],
      },
    ],
  },
  reached,
  model: expectedOf,
  driver: (plan, observe) => {
    const checking = Effect.suspend(() => checkAll(plan)).pipe(
      Effect.match({
        onFailure: ({ message }): readonly string[] => [message],
        onSuccess: (found) => found,
      }),
    );
    return Effect.promise(() => Effect.runPromiseExit(checking)).pipe(
      Effect.map(
        Exit.match({ onFailure: (cause) => [String(cause)], onSuccess: (outcome) => outcome }),
      ),
      Effect.flatMap((outcome) =>
        Effect.sync(() => {
          observe(OUTCOME, outcome);
        }),
      ),
      Effect.runPromise,
    );
  },
  check: (plan, observations, expected) => {
    const law = Option.match(firstOf(plan, [THROWS, FAILS]), {
      onNone: () => FOUND_LAW,
      onSome: () => LAW,
    });
    const outcome = pipe(
      observations,
      Arr.map(({ value }) => value),
      Arr.head,
      Option.getOrElse((): unknown => "nothing observed"),
    );
    return differs(OUTCOME, law, outcome, expected) ?? pass;
  },
  calibrations: [
    {
      name: "names the first rule instead of the one that threw",
      law: LAW,
      history: { constructed: MOVED },
      corrupt: (observations): readonly Observation[] =>
        pipe(
          observations,
          Arr.map(({ checkpoint, value }) => ({
            checkpoint,
            value: [Str.replaceAll("p/two", "p/one")(String(value))],
          })),
        ),
    },
    {
      name: "loses what the rules found",
      law: FOUND_LAW,
      history: { constructed: QUIET },
      corrupt: (): readonly Observation[] => [{ checkpoint: OUTCOME, value: [] }],
    },
  ],
});
