import { hookFlags } from "@r_masseater/masseater-utils/hook-flags";
import { runMain } from "@r_masseater/masseater-utils/node-main";
import manifest from "@r_masseater/vite-plus-adopt/package.json" with { type: "json" };
import { Effect, Option, Path } from "effect";
import { Command } from "effect/cli";

import { checkPushedRefs } from "#/features/check-pushed-refs/index.ts";
import { runCi } from "#/features/sync-ci/index.ts";

import { lintMessageFile, lintMessageText, stagedSecrets } from "./hooks.ts";
import { prepare } from "./prepare.ts";
import { runAllChecks } from "./run-checks.ts";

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
    switched(input.prePush, checkPushedRefs),
    input.commitMsg.pipe(Option.map(lintMessageFile)),
    input.message.pipe(Option.map(lintMessageText)),
  ]).pipe(Option.getOrElse((): Hook => runAllChecks));

const inRepository = Effect.fn("inRepository")(function* inRepository(hook: Hook) {
  const path = yield* Path.Path;
  return yield* hook(path.resolve("."));
});

const ci = Command.make("ci", {}, () => inRepository(runCi)).pipe(
  Command.withDescription(
    "Puts the shared setup action into every job and workflow that runs vp, and drops the hand-written Actions caches",
  ),
);

const vpa = Command.make("vpa", hookFlags, (input) => inRepository(hookOf(input))).pipe(
  Command.withDescription("Runs every check configured in vite.config.ts"),
  Command.withSubcommands([ci]),
);

runMain("vpa")(Command.run(vpa, { version: manifest.version }));
