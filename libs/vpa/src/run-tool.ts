import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Outcome } from "./diagnostic.ts";
import { checksFailed } from "./errors.ts";
import type { ToolError } from "./errors.ts";
import { fixing } from "./fix-files.ts";
import { leftoversOf } from "./leftover.ts";
import { loadConfig } from "./load-settings.ts";
import { registeredTool } from "./tool.ts";
import type { RegisteredTool, Runner, Tool, ToolServices } from "./tool.ts";

/** @hime5 vpa.run-tool.empty */
const EMPTY = 0;

/** @hime5 vpa.run-tool.indent */
const INDENT = "  ";

const failureOf = (message: string, detail: readonly string[]): Effect.Effect<never, ToolError> =>
  pipe(
    detail,
    Arr.map((line) => `${INDENT}${line}`),
    Arr.prepend(message),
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
  leftoversOf(tool, root).pipe(
    Effect.flatMap(
      Arr.match({
        onEmpty: () => Effect.void,
        onNonEmpty: (found) =>
          failureOf(
            `vite.config.ts の外に設定がある。必要なものを vite.config.ts の ${tool.key} に移して消す`,
            found,
          ),
      }),
    ),
  );

const refuseEmpty = (key: string, outcome: Outcome): Effect.Effect<Outcome, ToolError> =>
  Option.match(emptyReason(outcome), {
    onNone: () => Effect.succeed(outcome),
    onSome: (reason) => failureOf(reason, [`vite.config.ts の ${key} を確かめる`]),
  });

/**
 * @hime5 vpa.run-tool.check
 * @stability experimental
 */
export interface Check {
  readonly tool: RegisteredTool;
  readonly runner: Runner;
  readonly root: string;
  readonly given: readonly string[];
  readonly fix: boolean;
}

const refuseUndeclared = ({ runner, given, fix }: Check): Effect.Effect<void, ToolError> => {
  if (runner.takes === "nothing" && Arr.isReadonlyArrayNonEmpty(given)) {
    return failureOf("引数は取らない", given);
  }
  if (fix && !runner.fixes) {
    return failureOf("指摘を直す機能は無い", []);
  }
  return Effect.void;
};

const pathspecsIn = ({ runner, given }: Check): readonly string[] => {
  if (runner.takes === "pathspecs") {
    return given;
  }
  return [];
};

/** @stability experimental */
export const checkIn = (check: Check): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* checkRoot() {
    const { tool, runner, root, given, fix } = check;
    yield* refuseUndeclared(check);
    const config = yield* loadConfig(root, tool.key).pipe(Effect.withSpan("vpa.config"));
    yield* refuseLeftovers(tool, root);
    const run = runner.run(root, config, given).pipe(Effect.withSpan(`${tool.key}.check`));
    const outcome = yield* Effect.suspend(() => {
      if (fix) {
        return fixing({ root, given: pathspecsIn(check), check: run });
      }
      return run;
    });
    return yield* refuseEmpty(tool.key, outcome);
  });

const runRegistered =
  (fix: boolean) =>
  <Key extends string, Settings, Encoded>(
    { key }: Tool<Key, Settings, Encoded>,
    root: string,
    given: readonly string[] = [],
  ): Effect.Effect<Outcome, ToolError, ToolServices> =>
    Effect.gen(function* runCheck() {
      const tool = yield* Effect.fromOption(registeredTool(key));
      const runner = yield* Effect.fromOption(tool.check);
      return { tool, runner, root, given, fix };
    }).pipe(
      Effect.mapError(() => checksFailed(`${key} は登録されていない`)),
      Effect.flatMap(checkIn),
    );

/** @stability experimental */
export const checkTool = <Key extends string, Settings, Encoded>(
  tool: Tool<Key, Settings, Encoded>,
  root: string,
  given?: readonly string[],
): Effect.Effect<Outcome, ToolError, ToolServices> => runRegistered(false)(tool, root, given);

/** @stability experimental */
export const fixTool = <Key extends string, Settings, Encoded>(
  tool: Tool<Key, Settings, Encoded>,
  root: string,
  given?: readonly string[],
): Effect.Effect<Outcome, ToolError, ToolServices> => runRegistered(true)(tool, root, given);
