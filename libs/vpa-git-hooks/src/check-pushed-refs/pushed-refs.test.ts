import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { pushedRefsIn } from "./pushed-refs.ts";
import type { PushedRef } from "./pushed-refs.ts";

/** @hime5 vpa-git-hooks.test.pushed-refs.push */
interface Push extends PushedRef {
  readonly remoteOid: string;
}

/** @hime5 vpa-git-hooks.test.pushed-refs.plan */
interface Plan {
  readonly before: readonly Push[];
  readonly stray: string;
  readonly after: readonly Push[];
  readonly endsBlank: boolean;
}

/** @hime5 vpa-git-hooks.test.pushed-refs.runs */
const RUNS = 200;

/** @hime5 vpa-git-hooks.test.pushed-refs.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-git-hooks.test.pushed-refs.most-refs */
const MOST_REFS = 3;

/** @hime5 vpa-git-hooks.test.pushed-refs.law */
const LAW = "each line of Git is one pushed ref, and a text with any other line is not read";

/** @hime5 vpa-git-hooks.test.pushed-refs.refs */
const REFS = "refs";

/** @hime5 vpa-git-hooks.test.pushed-refs.not-read */
const NOT_READ = "not read";

/** @hime5 vpa-git-hooks.test.pushed-refs.no-stray */
const NO_STRAY = "";

/** @hime5 vpa-git-hooks.test.pushed-refs.sha1 */
const SHA1 = "5b17c0de5b17c0de5b17c0de5b17c0de5b17c0de";

/** @hime5 vpa-git-hooks.test.pushed-refs.sha256 */
const SHA256 = "9a00000000000000000000000000000000000000000000000000000000000001";

/** @hime5 vpa-git-hooks.test.pushed-refs.no-commit */
const NO_COMMIT = "0000000000000000000000000000000000000000";

/** @hime5 vpa-git-hooks.test.pushed-refs.of-several-words */
const OF_SEVERAL_WORDS = ["HEAD@{1 day ago}", ":/fix  the build", `:/revert ${SHA1}`];

/** @hime5 vpa-git-hooks.test.pushed-refs.strays */
const STRAYS = [
  `HEAD ${SHA1} refs/heads/work`,
  `HEAD refs/heads/work ${NO_COMMIT}`,
  `HEAD@{1 day ago} ${SHA1} refs/heads/work`,
  `HEAD@{1 day ago} refs/heads/work ${NO_COMMIT}`,
  ` ${SHA1} refs/heads/work ${NO_COMMIT}`,
  "every check has passed",
  " ",
];

/** @hime5 vpa-git-hooks.test.pushed-refs.oid-arb */
const oidArb = constantFrom(SHA1, SHA256, NO_COMMIT);

/** @hime5 vpa-git-hooks.test.pushed-refs.push-arb */
const pushArb = record({
  localRef: constantFrom("refs/heads/work", "HEAD", "(delete)", SHA1, ...OF_SEVERAL_WORDS),
  localOid: oidArb,
  remoteRef: constantFrom("refs/heads/work", "refs/heads/a/b", "refs/tags/v1", "refs/notes/x"),
  remoteOid: oidArb,
});

/** @hime5 vpa-git-hooks.test.pushed-refs.plan-arb */
const planArb = record({
  before: array(pushArb, { maxLength: MOST_REFS }),
  stray: constantFrom(...Arr.replicate(NO_STRAY, STRAYS.length), ...STRAYS),
  after: array(pushArb, { maxLength: MOST_REFS }),
  endsBlank: boolean(),
});

const pushesOf = ({ before, after }: Plan): readonly Push[] => [...before, ...after];

const linesOf = (pushes: readonly Push[]): readonly string[] =>
  pipe(
    pushes,
    Arr.map(({ localRef, localOid, remoteRef, remoteOid }) =>
      Arr.join([localRef, localOid, remoteRef, remoteOid], " "),
    ),
  );

const textOf = ({ before, stray, after, endsBlank }: Plan): string => {
  const middle = pipe([stray], Arr.filter(Str.isNonEmpty));
  const end = pipe(
    [NO_STRAY],
    Arr.filter(() => endsBlank),
  );
  return pipe(
    [...linesOf(before), ...middle, ...linesOf(after), ...end],
    Arr.map(Str.concat("\n")),
    Arr.join(""),
  );
};

/** @hime5 vpa-git-hooks.test.pushed-refs.states */
const STATES: Readonly<Record<string, (plan: Plan) => boolean>> = {
  "no ref": (plan) => plan.stray === NO_STRAY && Arr.isReadonlyArrayEmpty(pushesOf(plan)),
  "a local ref of several words": (plan) =>
    plan.stray === NO_STRAY &&
    pipe(
      pushesOf(plan),
      Arr.some(({ localRef }) => Arr.contains(OF_SEVERAL_WORDS, localRef)),
    ),
  "a stray line among refs": ({ before, stray, after }) =>
    stray !== NO_STRAY && Arr.isReadonlyArrayNonEmpty(before) && Arr.isReadonlyArrayNonEmpty(after),
};

oracleProperty({
  id: "vpa-git-hooks.pushed-refs.git-lines",
  owns: [
    "src/check-pushed-refs/pushed-refs.ts#pushedRefsIn",
    "src/check-pushed-refs/pushed-refs.ts#pushedRefOf",
  ],
  law: {
    statement:
      "Each line that Git gives a pre-push hook is read as the local ref as the user wrote it, spaces included, its object name and the remote ref, in the order of the lines. Blank lines count for nothing. A text that holds any other line is not read at all.",
    authority: "githooks(5), pre-push",
    limits:
      "At most six refs in a push, at most one stray line, and no line break in the name of a ref.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: Rec.keys(STATES),
    constructed: [
      {
        name: "nothing to push",
        enters: ["no ref"],
        build: (plan: Plan): Plan => ({ ...plan, before: [], stray: NO_STRAY, after: [] }),
      },
      {
        name: "a ref given by its date or message",
        enters: ["a local ref of several words"],
        build: (plan: Plan): Plan => ({
          ...plan,
          stray: NO_STRAY,
          before: pipe(
            OF_SEVERAL_WORDS,
            Arr.map((localRef) => ({
              localRef,
              localOid: SHA1,
              remoteRef: "refs/heads/work",
              remoteOid: NO_COMMIT,
            })),
          ),
        }),
      },
      {
        name: "a line without its object name",
        enters: ["a stray line among refs"],
        build: (plan: Plan): Plan => {
          const push = {
            localRef: "refs/heads/work",
            localOid: SHA1,
            remoteRef: "refs/heads/work",
            remoteOid: NO_COMMIT,
          };
          return {
            ...plan,
            before: [push],
            stray: `HEAD@{1 day ago} refs/heads/work ${NO_COMMIT}`,
            after: [push],
          };
        },
      },
    ],
  },
  reached: (plan) =>
    pipe(
      Rec.toEntries(STATES),
      Arr.filter(([, holds]) => holds(plan)),
      Arr.map(([name]) => name),
    ),
  model: (plan): unknown => {
    if (plan.stray !== NO_STRAY) {
      return NOT_READ;
    }
    return pipe(
      pushesOf(plan),
      Arr.map(({ localRef, localOid, remoteRef }) => ({ localRef, localOid, remoteRef })),
    );
  },
  driver: (plan, observe) =>
    Effect.sync((): Option.Option<unknown> => pushedRefsIn(textOf(plan))).pipe(
      Effect.map(Option.getOrElse(() => NOT_READ)),
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(REFS, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(REFS, LAW, observations, [{ checkpoint: REFS, value: expected }]) ?? pass,
  calibrations: [
    {
      name: "reads the fields from the left",
      law: LAW,
      history: { constructed: "a ref given by its date or message" },
      corrupt: (): readonly Observation[] => [
        {
          checkpoint: REFS,
          value: [{ localRef: "HEAD@{1", localOid: "day", remoteRef: "ago}" }],
        },
      ],
    },
  ],
});
