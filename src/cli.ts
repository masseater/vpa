import { hookFlags } from "@r_masseater/node-repo/hook-flags";
import { runMain } from "@r_masseater/node-repo/node-main";
import { Effect, Option, Path } from "effect";
import { Command } from "effect/cli";

import manifest from "#package.json" with { type: "json" };

import { lintMessageFile, lintMessageText, stagedSecrets } from "./hooks.ts";
import { prePush } from "./pre-push.ts";
import { prepare } from "./prepare.ts";
import { runAllChecks } from "./run-checks.ts";

/** @hime5 vite-plus-adopt.cli.hook-input */
interface HookInput {
  readonly prepare: boolean;
  readonly staged: boolean;
  readonly prePush: boolean;
  readonly commitMsg: Option.Option<string>;
  readonly message: Option.Option<string>;
}

type Hook = typeof runAllChecks;

const switched = (on: boolean, hook: Hook): Option.Option<Hook> =>
  Option.liftPredicate(hook, () => on);

const hookOf = (input: HookInput): Hook =>
  Option.firstSomeOf([
    switched(input.prepare, prepare),
    switched(input.staged, stagedSecrets),
    switched(input.prePush, prePush),
    input.commitMsg.pipe(Option.map(lintMessageFile)),
    input.message.pipe(Option.map(lintMessageText)),
  ]).pipe(Option.getOrElse((): Hook => runAllChecks));

const inRepository = Effect.fn("inRepository")(function* inRepository(hook: Hook) {
  const path = yield* Path.Path;
  return yield* hook(path.resolve("."));
});

/** @hime5 vite-plus-adopt.cli.command */
const vpa = Command.make("vpa", hookFlags, (input) => inRepository(hookOf(input))).pipe(
  Command.withDescription("Runs every check configured in vite.config.ts"),
);

/** @internal */
export const runCli = (): void => {
  vpa.pipe(Command.run({ version: manifest.version }), runMain("vpa"));
};
