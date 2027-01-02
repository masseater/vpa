import { reportFindings } from "@r_masseater/node-repo/findings";
import { checkTool } from "@r_masseater/vpa/run";
import type { commandOf } from "@r_masseater/vpa/run";
import { Effect, Option, Path } from "effect";
import { Argument, Command } from "effect/cli";

import manifest from "#package.json" with { type: "json" };

import { runFallow } from "./fallow-command.ts";
import { fallow } from "./fallow-tool.ts";

const check = Effect.fn(function* check(given: readonly string[]) {
  const path = yield* Path.Path;
  const outcome = yield* checkTool(fallow(), path.resolve("."), given);
  yield* reportFindings(outcome);
});

/**
 * @hime5 vpa-fallow.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = Command.make(
  fallow().name,
  {
    given: Argument.String("argument").pipe(
      Argument.withDescription(
        "Git pathspecs that limit the check, or a command of fallow and its arguments after --, which fallow runs with the settings of the check",
      ),
      Argument.variadic(),
    ),
  },
  ({ given }) =>
    runFallow(given).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => check(given),
          onSome: (code) =>
            Effect.sync(() => {
              process.exitCode = code;
            }),
        }),
      ),
    ),
).pipe(Command.withDescription(manifest.description));
