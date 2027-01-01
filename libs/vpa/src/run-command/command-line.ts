import { reportFindings } from "@r_masseater/node-repo/findings";
import {
  Array as Arr,
  Console,
  Effect,
  Match,
  Option,
  Path,
  Predicate,
  Record as Rec,
  pipe,
} from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { registeredTool } from "#/define-tool/index.ts";
import type {
  NamedArgument,
  RegisteredTool,
  RulesLister,
  Runner,
  Tool,
  ToolCli,
  ToolCommandLine,
  ToolServices,
  Usage,
} from "#/define-tool/index.ts";
import type { Finding } from "#/diagnostic.ts";
import type { CommandError, ToolError } from "#/errors.ts";
import { loadConfig } from "#/load-settings/index.ts";
import { checkIn } from "#/run-tool/index.ts";

import { listRules } from "./list-rules.ts";

const pathspecs = (): Argument.Argument<readonly string[]> =>
  Argument.String("pathspec").pipe(
    Argument.withDescription("Git pathspecs that limit the check to the files they list"),
    Argument.variadic(),
  );

const named = ({
  name,
  description,
  default: fallback,
}: NamedArgument): Argument.Argument<readonly string[]> => {
  const argument = Argument.String(name).pipe(Argument.withDescription(description));
  return pipe(
    Option.fromUndefinedOr(fallback),
    Option.match({
      onNone: () => argument,
      onSome: (value) => Argument.withDefault(argument, value),
    }),
    Argument.map((value) => [value]),
  );
};

const argumentsOf = ({ takes }: Usage): readonly Argument.Argument<readonly string[]>[] =>
  Match.value(takes).pipe(
    Match.when("nothing", () => []),
    Match.when("pathspecs", () => [pathspecs()]),
    Match.orElse((argument) => [named(argument)]),
  );

const flagsOf = ({ fixes }: Usage): readonly Flag.Flag<boolean>[] => {
  if (!fixes) {
    return [];
  }
  return [
    Flag.Boolean("fix").pipe(
      Flag.withDescription(
        "Rewrite the files for the findings that have a fix, then report the rest",
      ),
      Flag.withDefault(false),
    ),
  ];
};

const rulesFlag = (): Flag.Flag<boolean> =>
  Flag.Boolean("rules").pipe(
    Flag.withDescription(
      "List the rules that are on, with what they check and the files they apply to, and check nothing",
    ),
    Flag.withDefault(false),
  );

const withFixHint =
  ({ fixes }: Usage) =>
  (finding: Finding): Finding => {
    if (!fixes || Predicate.isUndefined(finding.fix)) {
      return finding;
    }
    return { ...finding, message: `${finding.message} (--fix を付けると直る)` };
  };

/** @hime5 vpa.command-line.given */
interface Given {
  readonly given: readonly (readonly string[])[];
  readonly fix: readonly boolean[];
  readonly rules: readonly boolean[];
}

/** @hime5 vpa.command-line.command-line */
type CommandLine = Command.Command<
  string,
  Given,
  Readonly<Record<string, never>>,
  CommandError,
  ToolServices
>;

const printRules = (
  tool: RegisteredTool,
  lister: RulesLister,
  given: readonly string[],
): Effect.Effect<void, ToolError, ToolServices> =>
  Effect.gen(function* print() {
    const path = yield* Path.Path;
    const root = path.resolve(".");
    const config = yield* loadConfig(root, tool.key);
    const rules = yield* lister(root, config, given);
    yield* Console.log(listRules(tool.name, rules));
  });

const reportCheck = (
  tool: RegisteredTool,
  runner: Runner,
  { given, fix }: Pick<Given, "fix" | "given">,
): Effect.Effect<void, CommandError, ToolServices> =>
  Effect.gen(function* report() {
    const path = yield* Path.Path;
    const outcome = yield* checkIn({
      tool,
      runner,
      root: path.resolve("."),
      given: Arr.flatten(given),
      fix: Arr.contains(fix, true),
    });
    const findings = pipe(outcome.findings, Arr.map(withFixHint(runner)));
    yield* reportFindings({ ...outcome, findings });
  });

const commandNamed =
  (tool: RegisteredTool) =>
  (
    name: string,
    runner: Runner,
    lister: Option.Option<RulesLister> = Option.none(),
  ): CommandLine => {
    const rules = pipe(Option.toArray(lister), Arr.map(rulesFlag));
    return Command.make(
      name,
      { given: argumentsOf(runner), fix: flagsOf(runner), rules },
      (asked) =>
        pipe(
          lister,
          Option.filter(() => Arr.contains(asked.rules, true)),
          Option.match({
            onNone: () => reportCheck(tool, runner, asked),
            onSome: (list) => printRules(tool, list, Arr.flatten(asked.given)),
          }),
        ),
    );
  };

const builtInCli: ToolCli = (command, commands) =>
  Arr.match(commands, {
    onEmpty: () => command,
    onNonEmpty: (all) => command.pipe(Command.withSubcommands(all)),
  });

const commandLineOf = (tool: RegisteredTool): Option.Option<ToolCommandLine> => {
  const commandOfTool = commandNamed(tool);
  const commands = pipe(
    Rec.toEntries(tool.commands),
    Arr.map(([name, runner]): ToolCommandLine =>
      commandOfTool(name, runner).pipe(Command.withDescription(runner.description)),
    ),
  );
  const cli = Option.getOrElse(tool.cli, () => builtInCli);
  return pipe(
    tool.check,
    Option.map((runner) =>
      cli(
        commandOfTool(tool.name, runner, tool.rules).pipe(
          Command.withDescription(tool.description),
        ),
        commands,
      ),
    ),
  );
};

/** @stability experimental */
export const commandOf = <Key extends string, Settings, Encoded>({
  key,
}: Tool<Key, Settings, Encoded>): ToolCommandLine =>
  pipe(registeredTool(key), Option.flatMap(commandLineOf), Option.getOrThrow);
