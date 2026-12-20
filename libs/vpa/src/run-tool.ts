import { runMain, setExitCode } from "@r_masseater/node-repo/node-main";
import {
  Array as Arr,
  Console,
  Effect,
  Option,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { Argument, Command } from "effect/cli";

import { summaryOf } from "./diagnostic.ts";
import type { Outcome } from "./diagnostic.ts";
import { checksFailed } from "./errors.ts";
import { leftoverFindings } from "./leftover.ts";
import { loadConfig } from "./load-settings.ts";
import { renderFindings } from "./render.ts";
import { registeredTool } from "./tool.ts";
import type {
  RegisteredTool,
  Runner,
  Tool,
  ToolError,
  ToolServices,
  ToolCli,
  ToolCommandLine,
} from "./tool.ts";

/** @hime5 vpa.run-tool.failed */
const FAILED = 1;

/** @hime5 vpa.run-tool.passed */
const PASSED = 0;

/** @hime5 vpa.run-tool.empty */
const EMPTY = 0;

/** @hime5 vpa.run-tool.indent */
const INDENT = "  ";

const pathspecs = (): Argument.Argument<readonly string[]> =>
  Argument.String("pathspec").pipe(
    Argument.withDescription(
      "Git pathspecs of the files to inspect, in place of the configured ones",
    ),
    Argument.variadic(),
  );

const failureOf = (
  tool: RegisteredTool,
  message: string,
  detail: readonly string[],
): Effect.Effect<never, ToolError> =>
  pipe(
    detail,
    Arr.map((line) => `${INDENT}${line}`),
    Arr.prepend(`${tool.name}: ${message}`),
    Arr.join("\n"),
    (text) => Effect.fail(checksFailed(text)),
  );

const emptyReason = (outcome: Outcome): Option.Option<string> =>
  Option.firstSomeOf([
    pipe(
      Option.fromUndefinedOr(outcome.files),
      Option.filter((files) => files === EMPTY),
      Option.map(() => "検査するファイルが 0 件"),
    ),
    pipe(
      Option.fromUndefinedOr(outcome.rules),
      Option.filter((rules) => rules === EMPTY),
      Option.map(() => "有効なルールが 0 個"),
    ),
  ]);

const exitCodeOf = ({ exitCode, findings }: Outcome): number =>
  exitCode ?? Arr.match(findings, { onEmpty: () => PASSED, onNonEmpty: () => FAILED });

const report = (
  tool: RegisteredTool,
  root: string,
  outcome: Outcome,
): Effect.Effect<void, never, ToolServices> =>
  Effect.gen(function* output() {
    const text = yield* renderFindings(root, outcome.findings);
    yield* Console.log(
      pipe([text, summaryOf(tool.name, outcome)], Arr.filter(Str.isNonEmpty), Arr.join("\n\n")),
    );
    yield* setExitCode(exitCodeOf(outcome) !== PASSED);
  });

const refuseLeftovers = (
  tool: RegisteredTool,
  root: string,
): Effect.Effect<void, ToolError, ToolServices> =>
  leftoverFindings(tool, root).pipe(
    Effect.flatMap(
      Arr.match({
        onEmpty: () => Effect.void,
        onNonEmpty: (found) =>
          failureOf(
            tool,
            "vite.config.ts の外に設定ファイルがある",
            pipe(
              found,
              Arr.map(({ file }) => file),
            ),
          ),
      }),
    ),
  );

const refuseEmpty = (tool: RegisteredTool, outcome: Outcome): Effect.Effect<Outcome, ToolError> =>
  Option.match(emptyReason(outcome), {
    onNone: () => Effect.succeed(outcome),
    onSome: (reason) => failureOf(tool, reason, [`vite.config.ts の ${tool.key} を確かめる`]),
  });

/** @hime5 vpa.run-tool.check */
interface Check {
  readonly tool: RegisteredTool;
  readonly runner: Runner;
  readonly root: string;
  readonly given: readonly string[];
}

const checkIn = ({
  tool,
  runner,
  root,
  given,
}: Check): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const config = yield* loadConfig(root);
    yield* refuseLeftovers(tool, root);
    const outcome = yield* runner.run(root, config, given);
    return yield* refuseEmpty(tool, outcome);
  });

/** @hime5 vpa.run-tool.no-check */
const NO_CHECK: Runner = {
  description: "No check",
  run: () => Effect.succeed({ findings: [] }),
};

/** @stability experimental */
export const checkTool = <Key extends string, Settings, Encoded>(
  given: Tool<Key, Settings, Encoded>,
  root: string,
  selected: readonly string[] = [],
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const tool = yield* Effect.fromOption(registeredTool(given.key)).pipe(
      Effect.mapError(() => checksFailed(`vpa: ${given.key} は登録されていない`)),
    );
    const runner = Option.getOrElse(tool.check, () => NO_CHECK);
    return yield* checkIn({ tool, runner, root, given: selected });
  });

const execute =
  (tool: RegisteredTool, runner: Runner) =>
  (given: readonly string[]): Effect.Effect<void, ToolError, ToolServices> =>
    Effect.gen(function* main() {
      const path = yield* Path.Path;
      const root = path.resolve(".");
      const outcome = yield* checkIn({ tool, runner, root, given });
      yield* report(tool, root, outcome);
    });

/** @hime5 vpa.run-tool.command-line */
type CommandLine = Command.Command<
  string,
  { readonly given: readonly string[] },
  Readonly<Record<string, never>>,
  ToolError,
  ToolServices
>;

const subcommandOf = (tool: RegisteredTool, name: string, runner: Runner): CommandLine =>
  Command.make(name, { given: pathspecs() }, ({ given }) => execute(tool, runner)(given)).pipe(
    Command.withDescription(runner.description),
  );

const rootCommandOf = (tool: RegisteredTool, runner: Runner): CommandLine =>
  Command.make(tool.name, { given: pathspecs() }, ({ given }) => execute(tool, runner)(given)).pipe(
    Command.withDescription(tool.description),
  );

const builtInCli: ToolCli = (command, commands) =>
  Arr.match(commands, {
    onEmpty: () => command,
    onNonEmpty: (all) => command.pipe(Command.withSubcommands(all)),
  });

/** @internal */
export const commandLineOf = (tool: RegisteredTool): ToolCommandLine => {
  const command = rootCommandOf(
    tool,
    Option.getOrElse(tool.check, () => NO_CHECK),
  );
  const commands = pipe(
    Rec.toEntries(tool.commands),
    Arr.map(([name, runner]): ToolCommandLine => subcommandOf(tool, name, runner)),
  );
  return Option.getOrElse(tool.cli, () => builtInCli)(command, commands);
};

/** @stability experimental */
export const runTool = <Key extends string, Settings, Encoded>(
  given: Tool<Key, Settings, Encoded>,
): void => {
  const tool = Option.getOrThrow(registeredTool(given.key));
  commandLineOf(tool).pipe(Command.run({ version: tool.version }), runMain(tool.name));
};
