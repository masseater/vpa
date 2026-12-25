import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Effect, Order, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { ignoreTextOf, isWritten, scriptsOf, usesLfs } from "./scripts.ts";
import type { Script } from "./scripts.ts";

/** @hime5 vpa-git-hooks.test.scripts.plan */
interface Plan {
  readonly listed: Readonly<Record<string, readonly string[]>>;
  readonly withLfs: boolean;
}

/** @hime5 vpa-git-hooks.test.scripts.attribute-line */
interface AttributeLine {
  readonly indent: string;
  readonly start: string;
  readonly attributes: readonly string[];
  readonly end: string;
}

type Driver<Given> = (
  given: Given,
  observe: (checkpoint: string, value: unknown) => void,
) => Promise<void>;

/** @hime5 vpa-git-hooks.test.scripts.runs */
const RUNS = 200;

/** @hime5 vpa-git-hooks.test.scripts.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-git-hooks.test.scripts.most-lines */
const MOST_LINES = 3;

/** @hime5 vpa-git-hooks.test.scripts.hooks */
const HOOKS = "hooks";

/** @hime5 vpa-git-hooks.test.scripts.hooks-law */
const HOOKS_LAW = "every hook runs git lfs where it needs it, then its commands in order";

/** @hime5 vpa-git-hooks.test.scripts.uses-lfs */
const USES_LFS = "uses lfs";

/** @hime5 vpa-git-hooks.test.scripts.uses-lfs-law */
const USES_LFS_LAW = "a line that sets filter=lfs uses git lfs, and a comment does not";

/** @hime5 vpa-git-hooks.test.scripts.lfs-attribute */
const LFS_ATTRIBUTE = "filter=lfs";

/** @hime5 vpa-git-hooks.test.scripts.lfs-hooks */
const LFS_HOOKS = ["post-checkout", "post-commit", "post-merge", "pre-push"];

/** @hime5 vpa-git-hooks.test.scripts.commands-arb */
const commandsArb = array(constantFrom("vp run verify", "vp install", "# a note"), {
  maxLength: MOST_LINES,
});

/** @hime5 vpa-git-hooks.test.scripts.listed-arb */
const listedArb = record(
  { "commit-msg": commandsArb, "post-merge": commandsArb, "pre-push": commandsArb },
  { requiredKeys: [] },
);

/** @hime5 vpa-git-hooks.test.scripts.attribute-line-arb */
const attributeLineArb = record({
  indent: constantFrom("", "  "),
  start: constantFrom("*.png", "#", "# *.png", "[attr]big", LFS_ATTRIBUTE),
  attributes: array(constantFrom(LFS_ATTRIBUTE, "-text", "filter=lfs2", "diff=lfs"), {
    maxLength: MOST_LINES,
  }),
  end: constantFrom("", " ", "\r"),
});

const observed =
  <Given>(checkpoint: string, read: (given: Given) => unknown): Driver<Given> =>
  (given, observe) =>
    Effect.sync(() => read(given)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(checkpoint, value);
        }),
      ),
      Effect.runPromise,
    );

const isCallOfLfs =
  (name: string) =>
  (line: string): boolean =>
    Str.endsWith(`git lfs ${name} "$@"`)(line);

const hookText = (name: string, calls: number, commands: readonly string[]): string =>
  `${name}: written, git lfs ${String(calls)} times, then ${Arr.join(commands, " and ")}`;

const readHook = ({ listed }: Plan, { name, text }: Script): string => {
  if (!isWritten(text)) {
    return `${name}: not written`;
  }
  const lines = pipe(Str.split(text, "\n"), Arr.filter(Str.isNonEmpty));
  const commands = Arr.takeRight(lines, (listed[name] ?? []).length);
  const calls = pipe(Arr.dropRight(lines, commands.length), Arr.filter(isCallOfLfs(name)));
  return hookText(name, calls.length, commands);
};

const expectedHook =
  ({ listed, withLfs }: Plan) =>
  (name: string): string =>
    hookText(name, Number(withLfs && Arr.contains(LFS_HOOKS, name)), listed[name] ?? []);

const namesOf = ({ listed, withLfs }: Plan): readonly string[] =>
  pipe(
    LFS_HOOKS,
    Arr.filter(() => withLfs),
    Arr.union(Rec.keys(listed)),
    Arr.sortBy(Order.String),
  );

oracleProperty({
  id: "vpa-git-hooks.scripts.hooks",
  owns: [
    "src/write-git-hooks/scripts.ts#scriptsOf",
    "src/write-git-hooks/scripts.ts#isWritten",
    "src/write-git-hooks/scripts.ts#ignoreTextOf",
    "src/write-git-hooks/scripts.ts#textOf",
  ],
  law: {
    statement:
      "Each hook that gitHooks lists gets one script that vpa install knows as its own and that runs the commands in the listed order. When the repository uses Git LFS, its four hooks exist too and call Git LFS once before the commands. Git is told to ignore each of these files and the drafts beside them, and nothing else.",
    authority: "libs/vpa-git-hooks/skills/wire-git-hooks/SKILL.md, Core Patterns",
    limits: "Three hooks with at most three commands each.",
  },
  histories: {
    arbitrary: record({ listed: listedArb, withLfs: boolean() }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan: Plan) => {
    const names = namesOf(plan);
    return {
      hooks: pipe(names, Arr.map(expectedHook(plan))),
      ignored: [
        "/.*",
        ...pipe(
          names,
          Arr.map((name) => `/${name}`),
        ),
        "",
      ],
    };
  },
  driver: observed(HOOKS, (plan: Plan) => {
    const scripts = scriptsOf(plan.listed, plan.withLfs);
    const names = pipe(
      scripts,
      Arr.map(({ name }) => name),
      Arr.sortBy(Order.String),
    );
    return {
      hooks: pipe(
        scripts,
        Arr.map((script) => readHook(plan, script)),
        Arr.sortBy(Order.String),
      ),
      ignored: Str.split(ignoreTextOf(names), "\n"),
    };
  }),
  check: (_plan, observations, expected) =>
    differs(HOOKS, HOOKS_LAW, observations, [{ checkpoint: HOOKS, value: expected }]) ?? pass,
});

oracleProperty({
  id: "vpa-git-hooks.scripts.attributes",
  owns: ["src/write-git-hooks/scripts.ts#usesLfs", "src/write-git-hooks/scripts.ts#setsLfs"],
  law: {
    statement:
      "A repository uses Git LFS when a line of its .gitattributes that is no comment sets filter=lfs, wherever in the line the attribute stands.",
    authority: "gitattributes(5), Description",
    limits:
      "At most three lines. Whether a later line takes the filter away again is not looked at.",
  },
  histories: {
    arbitrary: array(attributeLineArb, { maxLength: MOST_LINES }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (lines: readonly AttributeLine[]) =>
    pipe(
      lines,
      Arr.some(
        ({ start, attributes }) =>
          !Str.startsWith("#")(start) && Arr.contains(attributes, LFS_ATTRIBUTE),
      ),
    ),
  driver: observed(USES_LFS, (lines: readonly AttributeLine[]) =>
    pipe(
      lines,
      Arr.map(
        ({ indent, start, attributes, end }) =>
          `${indent}${Arr.join([start, ...attributes], " ")}${end}`,
      ),
      Arr.join("\n"),
      usesLfs,
    ),
  ),
  check: (_lines, observations, expected) =>
    differs(USES_LFS, USES_LFS_LAW, observations, [{ checkpoint: USES_LFS, value: expected }]) ??
    pass,
});
