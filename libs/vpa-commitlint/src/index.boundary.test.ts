import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { commandOf } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, pipe } from "effect";
import { Command } from "effect/cli";

import { commitlint } from "./index.ts";

/** @hime5 vpa-commitlint.test.index.strays */
const STRAYS = [
  ["feat: one"],
  ["--fix"],
  ["file"],
  ["file", "one", "two"],
  ["message"],
  ["message", "feat:", "one"],
];

/** @hime5 vpa-commitlint.test.index.refuses-stray-arguments */
const refusesStrayArguments = Effect.gen(function* refuses() {
  const runWith = Command.runWith(commandOf(commitlint()), { version: "0.0.0" });
  const refused = yield* Effect.forEach(STRAYS, (args) => Effect.flip(runWith(args)), {
    concurrency: 1,
  });
  deepStrictEqual(
    pipe(
      refused,
      Arr.map(({ _tag }) => _tag),
    ),
    pipe(
      STRAYS,
      Arr.map(() => "ShowHelp"),
    ),
  );
});

/** @hime5 vpa-commitlint.test.index.is-never-replayed */
const isNeverReplayed = Effect.sync(() => {
  strictEqual(commitlint().task.cache, false);
});

layer(platformLayer)("vpa-commitlint", (it) => {
  it.effect("refuses arguments that it would not look at", () => refusesStrayArguments);

  it.effect("runs each time, because git history is no input of a task", () => isNeverReplayed);
});
