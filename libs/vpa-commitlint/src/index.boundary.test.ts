import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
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

/** @hime5 vpa-commitlint.test.index.load-entry */
const LOAD_ENTRY = `
import { registerHooks } from "node:module";
import "@r_masseater/vpa";
const loaded = [];
registerHooks({
  load: (url, context, nextLoad) => {
    loaded.push(url.split("/").at(-1));
    return nextLoad(url, context);
  },
});
await import(process.argv[1]);
process.stdout.write(loaded.sort().join(" "));
`;

/** @hime5 vpa-commitlint.test.index.loads-no-check */
const loadsNoCheck = Effect.gen(function* loadsNoCheck() {
  const loaded = yield* run(
    "node",
    ["--input-type=module", "--eval", LOAD_ENTRY, import.meta.resolve("./index.ts")],
    { cwd: "." },
  );
  strictEqual(loaded, "commands.ts index.ts package.json settings.ts");
});

layer(platformLayer)("vpa-commitlint", (it) => {
  it.effect("refuses arguments that it would not look at", () => refusesStrayArguments);

  it.effect("runs each time, because git history is no input of a task", () => isNeverReplayed);

  it.effect("loads its settings alone until a check runs", () => loadsNoCheck);
});
