import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { commitsIn } from "./commit-log.ts";

/** @hime5 vpa-commitlint.test.commit-log.plan-commit */
interface PlanCommit {
  readonly name: string;
  readonly isMerge: boolean;
  readonly isFirst: boolean;
  readonly subject: string;
  readonly rest: readonly string[];
}

/** @hime5 vpa-commitlint.test.commit-log.runs */
const RUNS = 200;

/** @hime5 vpa-commitlint.test.commit-log.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-commitlint.test.commit-log.most-lines */
const MOST_LINES = 3;

/** @hime5 vpa-commitlint.test.commit-log.law */
const LAW = "each commit of the log is read with its whole message";

/** @hime5 vpa-commitlint.test.commit-log.commits */
const COMMITS = "commits";

/** @hime5 vpa-commitlint.test.commit-log.line-arb */
const lineArb = constantFrom("", " ", "feat: x", "# a note", "a\u001Fb", "\u001F", "日本語", "\r");

/** @hime5 vpa-commitlint.test.commit-log.plan-arb */
const planArb = array(
  record({
    name: constantFrom("0a1b2c3", "fffffff"),
    isMerge: boolean(),
    isFirst: boolean(),
    subject: lineArb,
    rest: array(lineArb, { maxLength: MOST_LINES }),
  }),
  { maxLength: MOST_LINES },
);

const messageOf = ({ subject, rest }: PlanCommit): string => Arr.join([subject, ...rest], "\n");

const parentsOf = ({ isFirst, isMerge }: PlanCommit): string => {
  if (isFirst) {
    return "";
  }
  if (isMerge) {
    return "1111 2222";
  }
  return "1111";
};

const logOf = (commits: readonly PlanCommit[]): string =>
  pipe(
    commits,
    Arr.map((commit) => `${commit.name}\u001F${parentsOf(commit)}\u001F${messageOf(commit)}\0`),
    Arr.join(""),
  );

const valueIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
    Arr.head,
    Option.getOrElse(() => "nothing observed"),
  );

oracleProperty({
  id: "vpa-commitlint.commit-log.records",
  owns: ["src/read-commits/commit-log.ts#commitsIn", "src/read-commits/commit-log.ts#commitOf"],
  law: {
    statement:
      "Every commit that git log prints is read once, in the order of the log, under its name and first line, with its message as it is stored, blank or not, and with whether the log shows a parent of it.",
    authority: "libs/vpa-commitlint/skills/lint-commit-messages/SKILL.md, The range of commits",
    limits:
      "At most three commits with messages of at most four lines. That git log prints this form is checked with real commits in git-commits.boundary.test.ts.",
  },
  histories: { arbitrary: planArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (commits: readonly PlanCommit[]) =>
    pipe(
      commits,
      Arr.map((commit) => ({
        source: `${commit.name} ${commit.subject}`,
        message: messageOf(commit),
        hasParents: !commit.isFirst,
      })),
    ),
  driver: (commits, observe) =>
    Effect.sync((): unknown => commitsIn(logOf(commits))).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(COMMITS, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_commits, observations, expected) =>
    differs(COMMITS, LAW, valueIn(observations), expected) ?? pass,
});
