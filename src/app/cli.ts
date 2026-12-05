import { hookFlags } from "@r_masseater/masseater-utils/hook-flags";
import { runMain } from "@r_masseater/masseater-utils/node-main";
import manifest from "@r_masseater/vite-plus-adopt/package.json" with { type: "json" };
import { Effect, Option, Path } from "effect";
import { Command, Flag } from "effect/cli";

import { lintMessageFile, lintMessageText, onlyCheck, skipCheck, stagedSecrets } from "./hooks.ts";
import { prePush } from "./pre-push.ts";
import { prepare } from "./prepare.ts";
import { runAllChecks } from "./run-checks.ts";

interface HookInput {
  readonly prepare: boolean;
  readonly staged: boolean;
  readonly prePush: boolean;
  readonly commitMsg: Option.Option<string>;
  readonly message: Option.Option<string>;
  readonly check: Option.Option<string>;
  readonly skip: Option.Option<string>;
}

const checkFlags = {
  check: Flag.String("check").pipe(
    Flag.withDescription("Runs only this check, such as fallow"),
    Flag.optional,
  ),
  skip: Flag.String("skip").pipe(
    Flag.withDescription("Runs every check but this one"),
    Flag.optional,
  ),
};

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
    input.check.pipe(Option.map(onlyCheck)),
    input.skip.pipe(Option.map(skipCheck)),
  ]).pipe(Option.getOrElse((): Hook => runAllChecks));

const inRepository = Effect.fn("inRepository")(function* inRepository(hook: Hook) {
  const path = yield* Path.Path;
  return yield* hook(path.resolve("."));
});

const vpa = Command.make("vpa", { ...hookFlags, ...checkFlags }, (input) =>
  inRepository(hookOf(input)),
).pipe(Command.withDescription("Runs every check configured in vite.config.ts"));

vpa.pipe(Command.run({ version: manifest.version }), runMain("vpa"));
