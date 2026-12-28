import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Path, Schema, String as Str, pipe } from "effect";

import { FALLOW_COMMANDS, isForFallow } from "./fallow-command.ts";

/** @hime5 vpa-fallow.test.fallow-command.capabilities */
const Capabilities = Schema.Struct({
  commands: Schema.Array(Schema.Struct({ name: Schema.String })),
});

/** @hime5 vpa-fallow.test.fallow-command.knows-every-command */
const knowsEveryCommand = Effect.gen(function* knowsEveryCommand() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(
    path.resolve(import.meta.dirname, "../node_modules/fallow/capabilities.json"),
  );
  const { commands } = yield* Schema.decodeEffect(Schema.fromJsonString(Capabilities))(text);
  const names = pipe(
    commands,
    Arr.map(({ name }) => name),
    Arr.sortWith((name) => name, Str.Order),
  );
  deepStrictEqual(FALLOW_COMMANDS, names);
});

/** @hime5 vpa-fallow.test.fallow-command.for-fallow */
const FOR_FALLOW = [["dead-code", "--trace", "src/a.ts:a"], ["--help"], ["--score"]];

/** @hime5 vpa-fallow.test.fallow-command.for-the-check */
const FOR_THE_CHECK = [[], ["src/*.ts"], ["./security"]];

layer(fixtureLayer)("the arguments of vpa-fallow", (it) => {
  it.effect("knows every command of the installed fallow", () => Effect.orDie(knowsEveryCommand));

  it.effect("takes a command or a flag to fallow and paths to the check", () =>
    Effect.sync(() => {
      deepStrictEqual(pipe(FOR_FALLOW, Arr.map(isForFallow)), [true, true, true]);
      deepStrictEqual(pipe(FOR_THE_CHECK, Arr.map(isForFallow)), [false, false, false]);
    }),
  );
});
