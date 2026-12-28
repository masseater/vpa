import { reportFindings } from "@r_masseater/node-repo/findings";
import {
  Array as Arr,
  Console,
  Effect,
  Option,
  Path,
  Predicate,
  Record as Rec,
  pipe,
} from "effect";
import { Argument, Command, Flag } from "effect/cli";

import type { Finding, Outcome } from "./diagnostic.ts";
import { checksFailed } from "./errors.ts";
import type { CommandError, ToolError } from "./errors.ts";
import { fixing } from "./fix-files.ts";
import { leftoverFindings } from "./leftover.ts";
import { listRules } from "./list-rules.ts";
import { loadConfig } from "./load-settings.ts";
import { registeredTool } from "./tool.ts";
import type {
  RegisteredTool,
  Runner,
  Tool,
  ToolServices,
  ToolCli,
  ToolCommandLine,
} from "./tool.ts";

/** @hime5 vpa.run-tool.empty */
const EMPTY = 0;

/** @hime5 vpa.run-tool.indent */
const INDENT = "  ";

const pathspecs = (): Argument.Argument<readonly string[]> =>
  Argument.String("pathspec").pipe(
    Argument.withDescription("Git pathspecs that limit the check to the files they list"),
    Argument.variadic(),
  );

const fixFlag = (): Flag.Flag<boolean> =>
  Flag.Boolean("fix").pipe(
    Flag.withDescription(
      "Rewrite the files for the findings that have a fix, then report the rest",
    ),
    Flag.withDefault(false),
  );

const rulesFlag = (): Flag.Flag<boolean> =>
  Flag.Boolean("rules").pipe(
    Flag.withDescription(
      "List the rules that are on, with what they check and the files they apply to, and check nothing",
    ),
    Flag.withDefault(false),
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
  readonly fix: boolean;
}

const checkIn = ({
  tool,
  runner,
  root,
  given,
  fix,
}: Check): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const config = yield* loadConfig(root, tool.key).pipe(Effect.withSpan("vpa.config"));
    yield* refuseLeftovers(tool, root);
    const run = runner.run(root, config, given).pipe(Effect.withSpan(`${tool.key}.check`));
    const outcome = yield* Effect.suspend(() => {
      if (fix) {
        return fixing({ root, given, check: run });
      }
      return run;
    });
    return yield* refuseEmpty(tool, outcome);
  });

/**
 * @stability experimental
 */
export interface SettingsCheck<Settings> {
  readonly root: string;
  readonly settings: Settings;
  readonly selected?: readonly string[];
}

/** @hime5 vpa.run-tool.no-check */
const NO_CHECK: Runner = {
  description: "No check",
  run: () => Effect.succeed({ findings: [] }),
};

const found = <Key extends string, Settings, Encoded>(
  given: Tool<Key, Settings, Encoded>,
): Effect.Effect<RegisteredTool, ToolError> =>
  Effect.fromOption(registeredTool(given.key)).pipe(
    Effect.mapError(() => checksFailed(`vpa: ${given.key} は登録されていない`)),
  );

const runRegistered =
  (fix: boolean) =>
  <Key extends string, Settings, Encoded>(
    given: Tool<Key, Settings, Encoded>,
    root: string,
    selected: readonly string[] = [],
  ): Effect.Effect<Outcome, ToolError, ToolServices> =>
    Effect.gen(function* check() {
      const tool = yield* found(given);
      const runner = Option.getOrElse(tool.check, () => NO_CHECK);
      return yield* checkIn({ tool, runner, root, given: selected, fix });
    });

/** @stability experimental */
export const checkTool = <Key extends string, Settings, Encoded>(
  given: Tool<Key, Settings, Encoded>,
  root: string,
  selected?: readonly string[],
): Effect.Effect<Outcome, ToolError, ToolServices> => runRegistered(false)(given, root, selected);

/** @stability experimental */
export const fixTool = <Key extends string, Settings, Encoded>(
  given: Tool<Key, Settings, Encoded>,
  root: string,
  selected?: readonly string[],
): Effect.Effect<Outcome, ToolError, ToolServices> => runRegistered(true)(given, root, selected);

/** @stability experimental */
export const checkSettings = <Key extends string, Settings>(
  given: Tool<Key, Settings>,
  { root, settings, selected = [] }: SettingsCheck<Settings>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  found(given).pipe(
    Effect.flatMap(({ check }) =>
      Option.getOrElse(check, () => NO_CHECK).run(
        root,
        { values: { [given.key]: settings }, files: [] },
        selected,
      ),
    ),
  );

const withFixHint =
  (tool: RegisteredTool) =>
  (finding: Finding): Finding => {
    if (Predicate.isUndefined(finding.fix)) {
      return finding;
    }
    return { ...finding, message: `${finding.message} (${tool.name} --fix で直る)` };
  };

/** @hime5 vpa.run-tool.given */
interface Given {
  readonly given: readonly string[];
  readonly fix: boolean;
}

/** @hime5 vpa.run-tool.root-given */
interface RootGiven extends Given {
  readonly rules: boolean;
}

const execute =
  (tool: RegisteredTool, runner: Runner) =>
  ({ given, fix }: Given): Effect.Effect<void, CommandError, ToolServices> =>
    Effect.gen(function* main() {
      const path = yield* Path.Path;
      const outcome = yield* checkIn({ tool, runner, root: path.resolve("."), given, fix });
      const findings = pipe(outcome.findings, Arr.map(withFixHint(tool)));
      yield* reportFindings({ ...outcome, findings });
    });

/** @hime5 vpa.run-tool.command-line */
type CommandLine = Command.Command<
  string,
  Given,
  Readonly<Record<string, never>>,
  CommandError,
  ToolServices
>;

/** @hime5 vpa.run-tool.root-command-line */
type RootCommandLine = Command.Command<
  string,
  RootGiven,
  Readonly<Record<string, never>>,
  CommandError,
  ToolServices
>;

const subcommandOf = (tool: RegisteredTool, name: string, runner: Runner): CommandLine =>
  Command.make(name, { given: pathspecs(), fix: fixFlag() }, execute(tool, runner)).pipe(
    Command.withDescription(runner.description),
  );

const printRules = (
  tool: RegisteredTool,
  given: readonly string[],
): Effect.Effect<void, ToolError, ToolServices> =>
  Effect.gen(function* print() {
    const path = yield* Path.Path;
    const lister = yield* Effect.fromOption(tool.rules).pipe(
      Effect.mapError(() => checksFailed(`${tool.name}: 一覧にできるルールが無い`)),
    );
    const root = path.resolve(".");
    const config = yield* loadConfig(root, tool.key);
    const rules = yield* lister(root, config, given);
    yield* Console.log(listRules(tool.name, rules));
  });

const rootCommandOf = (tool: RegisteredTool, runner: Runner): RootCommandLine =>
  Command.make(
    tool.name,
    { given: pathspecs(), fix: fixFlag(), rules: rulesFlag() },
    ({ rules, ...given }: RootGiven): Effect.Effect<void, CommandError, ToolServices> => {
      if (rules) {
        return printRules(tool, given.given);
      }
      return execute(tool, runner)(given);
    },
  ).pipe(Command.withDescription(tool.description));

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
export const commandOf = <Key extends string, Settings, Encoded>(
  given: Tool<Key, Settings, Encoded>,
): ToolCommandLine => pipe(registeredTool(given.key), Option.getOrThrow, commandLineOf);
