import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Option, Path, pipe } from "effect";

import { capabilitiesIn, isForFallow, withConfig } from "./fallow-capabilities.ts";
import { runFallow } from "./fallow-command.ts";

/** @hime5 vpa-fallow.test.fallow-command.config */
const CONFIG = "c.json";

/** @hime5 vpa-fallow.test.fallow-command.for-fallow */
const FOR_FALLOW = [["dead-code", "--trace", "src/a.ts:a"], ["--help"], ["--score"]];

/** @hime5 vpa-fallow.test.fallow-command.for-the-check */
const FOR_THE_CHECK = [[], ["src/*.ts"], ["./security"]];

/** @hime5 vpa-fallow.test.fallow-command.handed-over */
const HANDED_OVER: readonly (readonly [readonly string[], readonly string[]])[] = [
  [["dead-code"], ["dead-code", "--config", CONFIG]],
  [["--score"], ["--score", "--config", CONFIG]],
  [
    ["dead-code", "--", "src"],
    ["dead-code", "--config", CONFIG, "--", "src"],
  ],
  [
    ["explain", "fallow/unused-export"],
    ["explain", "fallow/unused-export"],
  ],
  [
    ["--format", "json", "explain", "security"],
    ["--format", "json", "explain", "security"],
  ],
  [["migrate"], ["migrate"]],
  [
    ["migrate", "v4"],
    ["migrate", "v4", "--config", CONFIG],
  ],
  [
    ["setup", "hooks"],
    ["setup", "hooks"],
  ],
];

/** @hime5 vpa-fallow.test.fallow-command.installed */
const installed = Effect.gen(function* installed() {
  const path = yield* Path.Path;
  const found = yield* capabilitiesIn(path.resolve(import.meta.dirname, ".."));
  return yield* Effect.fromOption(found);
}).pipe(Effect.orDie);

/** @hime5 vpa-fallow.test.fallow-command.succeeded */
const SUCCEEDED = 0;

/** @hime5 vpa-fallow.test.fallow-command.goes-where-it-belongs */
const goesWhereItBelongs = Effect.gen(function* goesWhereItBelongs() {
  const capabilities = yield* installed;
  const isOwn = isForFallow(capabilities);
  const own = pipe(FOR_FALLOW, Arr.map(isOwn));
  const others = pipe(FOR_THE_CHECK, Arr.map(isOwn));
  deepStrictEqual({ own, others }, { own: [true, true, true], others: [false, false, false] });
});

/** @hime5 vpa-fallow.test.fallow-command.carries-the-config */
const carriesTheConfig = Effect.gen(function* carriesTheConfig() {
  const capabilities = yield* installed;
  const handOver = withConfig(capabilities, CONFIG);
  const expected = pipe(
    HANDED_OVER,
    Arr.map(([, arguments_]) => arguments_),
  );
  const handed = pipe(
    HANDED_OVER,
    Arr.map(([given]) => handOver(given)),
  );
  deepStrictEqual(handed, expected);
});

/** @hime5 vpa-fallow.test.fallow-command.explains */
const explains = Effect.gen(function* explains() {
  const code = yield* runFallow(["explain", "fallow/unused-export"]);
  deepStrictEqual(code, Option.some(SUCCEEDED));
});

layer(fixtureLayer)("the arguments of vpa-fallow", (it) => {
  it.effect(
    "go to fallow when they name a command or a flag, and to the check otherwise",
    () => goesWhereItBelongs,
  );

  it.effect("carry the config only to the commands of fallow that read it", () => carriesTheConfig);

  it.effect("explain a rule through the command", () => explains);
});
