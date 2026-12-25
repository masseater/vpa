import { reportFindings } from "@r_masseater/node-repo/findings";
import { Array as Arr, Effect, Match, Option, Path, Predicate, Record as Rec, pipe } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import type { Finding } from "./diagnostic.ts";
import type { CommandError } from "./errors.ts";
import { checkIn } from "./run-tool.ts";
import { registeredTool } from "./tool.ts";
import type {
  NamedArgument,
  RegisteredTool,
  Runner,
  Tool,
  ToolCli,
  ToolCommandLine,
  ToolServices,
  Usage,
} from "./tool.ts";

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
}

/** @hime5 vpa.command-line.command-line */
type CommandLine = Command.Command<
  string,
  Given,
  Readonly<Record<string, never>>,
  CommandError,
  ToolServices
>;

const commandNamed =
  (tool: RegisteredTool) =>
  (name: string, runner: Runner): CommandLine =>
    Command.make(name, { given: argumentsOf(runner), fix: flagsOf(runner) }, ({ given, fix }) =>
      Effect.gen(function* main() {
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
      }),
    );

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
        commandOfTool(tool.name, runner).pipe(Command.withDescription(tool.description)),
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
