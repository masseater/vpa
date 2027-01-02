import { Array as Arr, Effect, Option, pipe } from "effect";

import { registeredTool } from "#/define-tool/index.ts";
import type { RegisteredTool, Runner, Tool, ToolServices } from "#/define-tool/index.ts";
import type { Outcome } from "#/diagnostic.ts";
import { checksFailed } from "#/errors.ts";
import type { ToolError } from "#/errors.ts";
import { loadConfig } from "#/load-settings/index.ts";

import { fixing } from "./fix-files.ts";
import { leftoversOf } from "./leftover.ts";

/** @hime5 vpa.run-tool.nothing-counted */
const NOTHING_COUNTED = 0;

/** @hime5 vpa.run-tool.empty-reasons */
const EMPTY_REASONS = [
  ["files", "検査するファイルが 0 件"],
  ["packages", "検査するパッケージが 0 個"],
  ["rules", "有効なルールが 0 個"],
] as const;

const emptyReason = (outcome: Outcome): Option.Option<string> =>
  pipe(
    EMPTY_REASONS,
    Arr.findFirst(([count]) => outcome[count] === NOTHING_COUNTED),
    Option.map(([, reason]) => reason),
  );

const refuseLeftovers = (
  tool: RegisteredTool,
  root: string,
): Effect.Effect<void, ToolError, ToolServices> =>
  leftoversOf(tool, root).pipe(
    Effect.flatMap(
      Arr.match({
        onEmpty: () => Effect.void,
        onNonEmpty: (found) =>
          Effect.fail(
            checksFailed(
              `vite.config.ts の外に設定がある。必要なものを vite.config.ts の ${tool.key} に移して消す`,
              found,
            ),
          ),
      }),
    ),
  );

const refuseEmpty = (key: string, outcome: Outcome): Effect.Effect<Outcome, ToolError> =>
  Option.match(emptyReason(outcome), {
    onNone: () => Effect.succeed(outcome),
    onSome: (reason) => Effect.fail(checksFailed(reason, [`vite.config.ts の ${key} を確かめる`])),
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
    return Effect.fail(checksFailed("引数は取らない", given));
  }
  if (fix && !runner.fixes) {
    return Effect.fail(checksFailed("指摘を直す機能は無い"));
  }
  return Effect.void;
};

/** @stability experimental */
export const checkIn = Effect.fn(function* checkIn(
  check: Check,
): Effect.fn.Return<Outcome, ToolError, ToolServices> {
  const { tool, runner, root, given, fix } = check;
  yield* refuseUndeclared(check);
  const config = yield* loadConfig(root, tool.key).pipe(Effect.withSpan("vpa.config"));
  yield* refuseLeftovers(tool, root);
  const run = (asked: readonly string[]): Effect.Effect<Outcome, ToolError, ToolServices> =>
    runner.run(root, config, asked).pipe(Effect.withSpan(`${tool.key}.check`));
  const outcome = yield* Effect.suspend(() => {
    if (fix) {
      return fixing({ root, given, takesPathspecs: runner.takes === "pathspecs", check: run });
    }
    return run(given);
  });
  return yield* refuseEmpty(tool.key, outcome);
});

type CheckingTool = Pick<Check, "runner" | "tool">;

const checkOf: (key: string) => Effect.Effect<CheckingTool, ToolError> = Effect.fn(
  function* checkOf(key: string) {
    const tool = yield* Effect.fromOption(registeredTool(key));
    const runner = yield* Effect.fromOption(tool.check);
    return { tool, runner };
  },
  (effect, key: string) =>
    effect.pipe(Effect.mapError(() => checksFailed(`${key} は登録されていない`))),
);

const runRegistered =
  (fix: boolean) =>
  <Key extends string, Settings, Encoded>(
    { key }: Tool<Key, Settings, Encoded>,
    root: string,
    given: readonly string[] = [],
  ): Effect.Effect<Outcome, ToolError, ToolServices> =>
    checkOf(key).pipe(Effect.flatMap((checking) => checkIn({ ...checking, root, given, fix })));

/** @stability experimental */
export interface SettingsCheck<Settings> {
  readonly root: string;
  readonly settings: Settings;
  readonly selected?: readonly string[];
}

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

/** @stability experimental */
export const checkSettings = <Key extends string, Settings>(
  { key }: Tool<Key, Settings>,
  { root, settings, selected = [] }: SettingsCheck<Settings>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  checkOf(key).pipe(
    Effect.flatMap(({ runner }) =>
      runner.run(root, { values: { [key]: settings }, files: [] }, selected),
    ),
  );
