import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Order, Record as Rec, pipe } from "effect";
import { constantFrom, integer, record, shuffledSubarray } from "fast-check";

import { tipsIn } from "./remote-tips.ts";

/** @hime5 vpa-git-hooks.test.remote-tips.plan */
interface Plan {
  readonly branches: readonly string[];
  readonly head: string;
  readonly noise: readonly string[];
  readonly pushed: readonly string[];
  readonly turn: number;
}

/** @hime5 vpa-git-hooks.test.remote-tips.runs */
const RUNS = 200;

/** @hime5 vpa-git-hooks.test.remote-tips.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-git-hooks.test.remote-tips.law */
const LAW = "the tips are those of the default branch and of the pushed branches, each once";

/** @hime5 vpa-git-hooks.test.remote-tips.tips */
const TIPS = "tips";

/** @hime5 vpa-git-hooks.test.remote-tips.detached */
const DETACHED = "detached";

/** @hime5 vpa-git-hooks.test.remote-tips.oids */
const OIDS: Readonly<Record<string, string>> = {
  main: "a0a0",
  work: "a1a1",
  "x/HEAD": "b0b0",
  "x/main": "b1b1",
};

/** @hime5 vpa-git-hooks.test.remote-tips.branches */
const BRANCHES = pipe(Rec.keys(OIDS), Arr.sortBy(Order.String));

/** @hime5 vpa-git-hooks.test.remote-tips.noise */
const NOISE = [
  "ref: refs/heads/work\trefs/remotes/origin/HEAD",
  "c0c0\trefs/remotes/origin/HEAD",
  "c1c1\trefs/heads/HEAD",
  "c2c2\trefs/copies/refs/heads/main",
];

/** @hime5 vpa-git-hooks.test.remote-tips.most-turns */
const MOST_TURNS = 9;

/** @hime5 vpa-git-hooks.test.remote-tips.no-turn */
const NO_TURN = 0;

/** @hime5 vpa-git-hooks.test.remote-tips.plan-arb */
const planArb = record({
  branches: shuffledSubarray(BRANCHES),
  head: constantFrom(DETACHED, ...BRANCHES),
  noise: shuffledSubarray(NOISE),
  pushed: shuffledSubarray(BRANCHES),
  turn: integer({ min: NO_TURN, max: MOST_TURNS }),
});

const oidOf = (branch: string): string => OIDS[branch] ?? "";

const headRowsOf = ({ branches, head }: Plan): readonly string[] => {
  if (head === DETACHED) {
    return ["d0d0\tHEAD"];
  }
  if (Arr.contains(branches, head)) {
    return [`ref: refs/heads/${head}\tHEAD`, `${oidOf(head)}\tHEAD`];
  }
  return [];
};

const listingOf = (plan: Plan): string => {
  const rows = [
    ...headRowsOf(plan),
    ...pipe(
      plan.branches,
      Arr.map((branch) => `${oidOf(branch)}\trefs/heads/${branch}`),
    ),
    ...plan.noise,
  ];
  return pipe([...Arr.drop(rows, plan.turn), ...Arr.take(rows, plan.turn)], Arr.join("\n"));
};

/** @hime5 vpa-git-hooks.test.remote-tips.states */
const STATES: Readonly<Record<string, (plan: Plan) => boolean>> = {
  "the default branch is pushed": ({ branches, head, pushed }) =>
    Arr.contains(branches, head) && Arr.contains(pushed, head),
  "a pushed branch is new": ({ branches, pushed }) =>
    Arr.isReadonlyArrayNonEmpty(Arr.difference(pushed, branches)),
  "no default branch": ({ branches, head }) => !Arr.contains(branches, head),
};

oracleProperty({
  id: "vpa-git-hooks.remote-tips.listing",
  owns: ["src/merge-remote/remote-tips.ts#tipsIn", "src/merge-remote/remote-tips.ts#linesOf"],
  law: {
    statement:
      "What git ls-remote prints for a remote gives the tip of its default branch and the tips of the pushed branches that it has, each branch once and with the commit that the remote holds. Other refs whose names end in the same words are not taken for them.",
    authority:
      "git-ls-remote(1), and libs/vpa-git-hooks/skills/wire-git-hooks/SKILL.md, Core Patterns",
    limits: "Four branches, one HEAD that names a branch or a commit, and four other refs.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(STATES),
    constructed: [
      {
        name: "pushes the default branch",
        enters: ["the default branch is pushed"],
        build: (plan: Plan): Plan => ({
          ...plan,
          branches: BRANCHES,
          head: "main",
          noise: NOISE,
          pushed: BRANCHES,
        }),
      },
      {
        name: "pushes a new branch",
        enters: ["a pushed branch is new"],
        build: (plan: Plan): Plan => ({
          ...plan,
          branches: ["main"],
          head: "main",
          pushed: ["work"],
        }),
      },
      {
        name: "asks a remote whose HEAD names no branch",
        enters: ["no default branch"],
        build: (plan: Plan): Plan => ({ ...plan, head: DETACHED }),
      },
    ],
  },
  reached: (plan) =>
    pipe(
      Rec.toEntries(STATES),
      Arr.filter(([, holds]) => holds(plan)),
      Arr.map(([name]) => name),
    ),
  model: ({ branches, head, pushed }) =>
    pipe(
      BRANCHES,
      Arr.filter(
        (branch) =>
          Arr.contains(branches, branch) && (branch === head || Arr.contains(pushed, branch)),
      ),
      Arr.map((branch) => `${branch} ${oidOf(branch)}`),
    ),
  driver: (plan, observe) =>
    Effect.sync(() => tipsIn(listingOf(plan), plan.pushed)).pipe(
      Effect.map(Arr.map(({ branch, oid }) => `${branch} ${oid}`)),
      Effect.map(Arr.sortBy(Order.String)),
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(TIPS, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(TIPS, LAW, observations, [{ checkpoint: TIPS, value: expected }]) ?? pass,
  calibrations: [
    {
      name: "takes a branch twice",
      law: LAW,
      history: { constructed: "pushes the default branch" },
      corrupt: (): readonly Observation[] => [
        { checkpoint: TIPS, value: ["main a0a0", "main a0a0"] },
      ],
    },
  ],
});
