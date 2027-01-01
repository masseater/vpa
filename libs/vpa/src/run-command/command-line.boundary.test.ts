import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Record as Rec, Ref, Schema, String as Str, pipe } from "effect";
import { Argument, Command } from "effect/cli";
import { TestConsole } from "effect/testing";

import { defineTool } from "#/define-tool/index.ts";
import type { ToolContext, ToolServices } from "#/define-tool/index.ts";
import type { Outcome } from "#/diagnostic.ts";

import { commandOf } from "./command-line.ts";

/** @hime5 vpa.test.command-line.services */
type Services = Command.Environment | ToolServices;

/** @hime5 vpa.test.command-line.runs */
const runs = Ref.makeUnsafe<readonly (readonly string[])[]>([]);

const recordedAs =
  (command: string) =>
  (context: ToolContext<unknown>): Effect.Effect<Outcome> =>
    Ref.update(runs, Arr.append([command, ...context.arguments])).pipe(Effect.as({ findings: [] }));

/** @hime5 vpa.test.command-line.recorder */
const recorder = defineTool({
  key: "recorder",
  manifest: { name: "@vpa-test/recorder", version: "0.0.0", description: "Records its runs" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  takes: "pathspecs",
  fixes: true,
  check: recordedAs("recorder"),
  commands: {
    staged: {
      description: "Records a run on what is staged",
      takes: "nothing",
      fixes: false,
      run: recordedAs("staged"),
    },
    commits: {
      description: "Records a run on commits",
      takes: { name: "range", description: "Git range of the commits", default: "main..HEAD" },
      fixes: false,
      run: recordedAs("commits"),
    },
    message: {
      description: "Records a run on a message",
      takes: { name: "text", description: "The message itself" },
      fixes: false,
      run: recordedAs("message"),
    },
  },
});

/** @hime5 vpa.test.command-line.name */
const name = Argument.String("name");

/** @hime5 vpa.test.command-line.greet */
const greet = Command.make("greet", { name }, (input) =>
  Ref.update(runs, Arr.append(["greet", input.name])),
);

/** @hime5 vpa.test.command-line.greeter */
const greeter = defineTool({
  key: "greeter",
  manifest: { name: "@vpa-test/greeter", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  takes: "nothing",
  fixes: false,
  check: recordedAs("greeter"),
  cli: (command, commands) => command.pipe(Command.withSubcommands([...commands, greet])),
});

/** @hime5 vpa.test.command-line.todo */
const TODO = { start: 0, end: 4 };

/** @hime5 vpa.test.command-line.finding */
const FINDING = {
  file: "a.md",
  message: "TODO is left",
  fix: { start: TODO.start, end: TODO.end, text: "" },
} as const;

/** @hime5 vpa.test.command-line.fixer */
const fixer = defineTool({
  key: "fixer",
  manifest: { name: "@vpa-test/fixer", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  takes: "pathspecs",
  fixes: true,
  check: () => Effect.succeed({ findings: [{ rule: "no-todo", ...FINDING }] }),
  commands: {
    staged: {
      description: "Finds the same, and cannot fix it",
      takes: "nothing",
      fixes: false,
      run: () => Effect.succeed({ findings: [{ rule: "no-staged-todo", ...FINDING }] }),
    },
  },
});

/** @hime5 vpa.test.command-line.ran */
interface Ran {
  readonly refused: readonly string[];
  readonly printed: string;
}

const running =
  (command: ReturnType<typeof commandOf>) =>
  (line: string): Effect.Effect<Ran, never, Services> =>
    Effect.gen(function* run() {
      const before = yield* TestConsole.logLines;
      const args = pipe(Str.split(line, " "), Arr.filter(Str.isNonEmpty));
      const refused = yield* Command.runWith(command, { version: "0.0.0" })(args).pipe(
        Effect.as<readonly string[]>([]),
        Effect.catchTags({
          ShowHelp: ({ errors }) =>
            Effect.succeed(
              pipe(
                errors,
                Arr.map(({ _tag }) => _tag),
              ),
            ),
          FindingsReported: () => Effect.succeed([]),
        }),
      );
      const lines = yield* TestConsole.logLines;
      const printed = pipe(lines, Arr.drop(before.length), Arr.map(String), Arr.join("\n"));
      return { refused, printed };
    }).pipe(Effect.orDie);

const ranBy = (
  command: ReturnType<typeof commandOf>,
  lines: readonly string[],
): Effect.Effect<readonly (readonly string[])[], never, Services> =>
  Effect.gen(function* record() {
    yield* Ref.set(runs, []);
    yield* Effect.forEach(lines, running(command), { concurrency: 1, discard: true });
    return yield* Ref.get(runs);
  });

/** @hime5 vpa.test.command-line.undeclared */
const UNDECLARED: Readonly<Record<string, readonly string[]>> = {
  "staged docs": ["UnexpectedArgument"],
  "staged --fix": ["UnrecognizedOption"],
  "commits v1 v2": ["UnexpectedArgument"],
  message: ["MissingArgument"],
  "message --fix text": ["UnrecognizedOption"],
  "docs --fxi": ["UnrecognizedOption"],
};

/** @hime5 vpa.test.command-line.help-parts */
const HELP_PARTS = [
  "Git pathspecs",
  "Git range of the commits",
  "The message itself",
  "--fix",
] as const;

/** @hime5 vpa.test.command-line.hands-over */
const handsOver = Effect.gen(function* handsOver() {
  const ran = yield* ranBy(commandOf(recorder), [
    "",
    "docs *.md",
    "staged",
    "commits",
    "commits v1..v2",
    "message feat:word",
  ]);
  deepStrictEqual(ran, [
    ["recorder"],
    ["recorder", "docs", "*.md"],
    ["staged"],
    ["commits", "main..HEAD"],
    ["commits", "v1..v2"],
    ["message", "feat:word"],
  ]);
});

/** @hime5 vpa.test.command-line.refuses */
const refuses = Effect.gen(function* refuses() {
  const lines = Rec.keys(UNDECLARED);
  const ran = yield* ranBy(commandOf(recorder), lines);
  const answers = yield* Effect.forEach(lines, running(commandOf(recorder)), { concurrency: 1 });
  const refused = pipe(
    answers,
    Arr.map((answer) => answer.refused),
  );
  deepStrictEqual({ ran, refused }, { ran: [], refused: Rec.values(UNDECLARED) });
});

/** @hime5 vpa.test.command-line.helps */
const helps = Effect.gen(function* helps() {
  const answers = yield* Effect.forEach(
    ["--help", "staged --help", "commits --help", "message --help"],
    running(commandOf(recorder)),
    { concurrency: 1 },
  );
  const shown = pipe(
    answers,
    Arr.map(({ printed }) =>
      pipe(
        HELP_PARTS,
        Arr.filter((part) => Str.includes(part)(printed)),
      ),
    ),
  );
  deepStrictEqual(shown, [
    ["Git pathspecs", "--fix"],
    [],
    ["Git range of the commits"],
    ["The message itself"],
  ]);
});

/** @hime5 vpa.test.command-line.brings */
const brings = Effect.gen(function* brings() {
  const ran = yield* ranBy(commandOf(greeter), ["greet world", ""]);
  deepStrictEqual(ran, [["greet", "world"], ["greeter"]]);
});

/** @hime5 vpa.test.command-line.hints */
const hints = Effect.gen(function* hints() {
  const answers = yield* Effect.forEach(["", "staged"], running(commandOf(fixer)), {
    concurrency: 1,
  });
  const hinted = pipe(
    answers,
    Arr.map(({ printed }) => ({
      found: Str.includes("TODO is left")(printed),
      hinted: Str.includes("TODO is left (--fix を付けると直る)")(printed),
    })),
  );
  deepStrictEqual(hinted, [
    { found: true, hinted: true },
    { found: true, hinted: false },
  ]);
});

layer(platformLayer)("commandOf", (it) => {
  it.effect("hands each command the arguments that it declares", () => handsOver);

  it.effect("runs nothing when a command gets what it does not declare", () => refuses);

  it.effect("shows in --help what the command takes and nothing else", () => helps);

  it.effect("runs a subcommand that the tool brings with its own arguments", () => brings);

  it.effect("tells which findings --fix repairs only where the command takes --fix", () => hints);
});
