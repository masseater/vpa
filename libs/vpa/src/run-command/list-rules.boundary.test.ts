import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Effect, Layer, Schema, String as Str } from "effect";
import { Command } from "effect/cli";
import { TestConsole } from "effect/testing";

import { defineTool } from "#/define-tool/index.ts";

import { commandOf } from "./command-line.ts";

/** @hime5 vpa.test.list-rules.version */
const VERSION = "0.0.0";

/** @hime5 vpa.test.list-rules.definition */
const DEFINITION = {
  module: import.meta.url,
  settings: Schema.Struct({}),
  takes: "pathspecs",
  fixes: false,
  check: () => Effect.die("it was not asked to check"),
} as const;

/** @hime5 vpa.test.list-rules.linter */
const linter = defineTool({
  ...DEFINITION,
  key: "listsRules",
  manifest: { name: "@vpa-test/lists-rules", version: VERSION },
  rules: () =>
    Effect.succeed([
      { id: "words/todo", description: "Leaves no TODO", files: ["*.md", "!old/**"], count: 2 },
    ]),
});

/** @hime5 vpa.test.list-rules.plain */
const plain = defineTool({
  ...DEFINITION,
  key: "listsNothing",
  manifest: { name: "@vpa-test/lists-nothing", version: VERSION },
});

const listed = Effect.fn(function* listed(tool: Parameters<typeof commandOf>[0]) {
  yield* Command.runWith(commandOf(tool), { version: VERSION })(["--rules"]);
  return yield* TestConsole.logLines;
});

layer(Layer.mergeAll(fixtureLayer, TestConsole.layer))("listing the rules of a tool", (it) => {
  it.effect("shows what each rule checks and where, and checks nothing", () =>
    Effect.gen(function* lists() {
      const lines = yield* Effect.orDie(listed(linter));
      deepStrictEqual(lines, [
        "lists-rules: 1 個のルールが有効\n  words/todo\n    Leaves no TODO\n    *.md, !old/** の 2 ファイル",
      ]);
    }),
  );

  it.effect("fails for a tool without rules", () =>
    Effect.gen(function* refuses() {
      yield* listed(plain).pipe(Effect.flip);
      const told = yield* TestConsole.errorLines;
      assertTrue(Str.includes("--rules")(String(told)));
    }),
  );
});
