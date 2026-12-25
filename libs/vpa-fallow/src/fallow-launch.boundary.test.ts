import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer, vi } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, FileSystem, Path, String as Str, pipe } from "effect";
import { TestClock } from "effect/testing";

import { CLEAN_PROJECT, LAUNCHER, checked, directoryWith } from "./fallow-check.test.fixture.ts";
import type { Files, FixtureServices } from "./fallow-check.test.fixture.ts";

type Settings = Parameters<typeof checked>[1];

const script = (lines: readonly string[]): string =>
  Arr.join(['const fs = require("node:fs");', ...lines, ""], "\n");

/** @hime5 vpa-fallow.test.fallow-launch.printed */
interface Printed {
  readonly code: string;
  readonly sarif: string;
  readonly report: string;
}

const standIn = ({ code, sarif, report }: Printed): Files => ({
  [LAUNCHER]: script([
    'fs.copyFileSync(__filename + ".report", process.argv.at(-1));',
    'process.stdout.write(fs.readFileSync(__filename + ".sarif"));',
    'console.error("fallow said why");',
    `process.exitCode = ${code};`,
  ]),
  [`${LAUNCHER}.report`]: report,
  [`${LAUNCHER}.sarif`]: sarif,
});

const failureOf = (
  files: Files,
  settings: Settings = {},
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* failed() {
    const root = yield* directoryWith(files);
    return yield* checked(root, settings).pipe(
      Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "passed" }),
    );
  });

/** @hime5 vpa-fallow.test.fallow-launch.tells-why-refused */
const tellsWhyRefused = Effect.gen(function* tellsWhyRefused() {
  const message = yield* failureOf(CLEAN_PROJECT, { unusedFiles: true });
  assertTrue(Str.includes("unknown field `unusedFiles`")(message));
  assertTrue(Str.includes("the fallow key of vite.config.ts")(message));
});

/** @hime5 vpa-fallow.test.fallow-launch.empty-sarif */
const EMPTY_SARIF = toJson({ runs: [] });

/** @hime5 vpa-fallow.test.fallow-launch.empty-report */
const EMPTY_REPORT = toJson({ gate_outcomes: {} });

/** @hime5 vpa-fallow.test.fallow-launch.fails-without-a-report */
const failsWithoutAReport = Effect.gen(function* failsWithoutAReport() {
  const messages = yield* Effect.forEach(
    [
      standIn({ code: "2", sarif: EMPTY_SARIF, report: EMPTY_REPORT }),
      standIn({ code: "0", sarif: "", report: EMPTY_REPORT }),
      standIn({ code: "1", sarif: EMPTY_SARIF, report: "" }),
    ],
    (files) => failureOf(files),
    { concurrency: "unbounded" },
  );
  const saysWhy = Str.endsWith("fallow said why");
  deepStrictEqual(pipe(messages, Arr.filter(saysWhy)), messages);
});

/** @hime5 vpa-fallow.test.fallow-launch.fails-when-killed */
const failsWhenKilled = Effect.gen(function* failsWhenKilled() {
  const message = yield* failureOf({
    [LAUNCHER]: script(['process.kill(process.pid, "SIGKILL");']),
  });
  assertTrue(Str.includes("fallow")(message));
});

/** @hime5 vpa-fallow.test.fallow-launch.talking-stand-in */
const TALKING_STAND_IN: Files = {
  [LAUNCHER]: script([
    'const told = ["FALLOW_PRODUCTION", "VPA_FALLOW_TEST"].filter((name) => name in process.env);',
    'console.error("loading ".repeat(200000));',
    'console.error("0.1s WARN given " + told.join(" and "));',
    "fs.writeFileSync(process.argv.at(-1), JSON.stringify({ gate_outcomes: {} }));",
    "console.log(JSON.stringify({ runs: [] }));",
  ]),
};

/** @hime5 vpa-fallow.test.fallow-launch.hands-on-the-environment */
const handsOnTheEnvironment = Effect.gen(function* handsOnTheEnvironment() {
  vi.stubEnv("FALLOW_PRODUCTION", "true");
  vi.stubEnv("VPA_FALLOW_TEST", "true");
  const root = yield* directoryWith(TALKING_STAND_IN);
  const { findings } = yield* checked(root);
  deepStrictEqual(
    pipe(
      findings,
      Arr.map(({ message }) => message),
    ),
    ["given VPA_FALLOW_TEST"],
  );
}).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));

/** @hime5 vpa-fallow.test.fallow-launch.time-to-answer */
const TIME_TO_ANSWER = "300 millis";

/** @hime5 vpa-fallow.test.fallow-launch.slow-stand-in */
const SLOW_STAND_IN: Files = {
  [LAUNCHER]: script([
    'const isStarted = (name) => name.endsWith(".started");',
    "const started = () => fs.readdirSync(__dirname).filter(isStarted).length;",
    'if (process.argv[2] === "security") {',
    "  setInterval(() => started() === 3 && process.exit(2), 10);",
    "} else {",
    '  require("node:child_process").spawn(process.execPath, [__dirname + "/worker"]);',
    "}",
  ]),
  "node_modules/fallow/bin/worker": script([
    'const say = (word) => fs.writeFileSync(__filename + process.pid + word, "");',
    'say(".started");',
    "setTimeout(process.exit, 60000);",
    'setInterval(() => fs.existsSync(__dirname + "/question") && say(".alive"), 10);',
  ]),
};

/** @hime5 vpa-fallow.test.fallow-launch.stops-the-others */
const stopsTheOthers = Effect.gen(function* stopsTheOthers() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* directoryWith(SLOW_STAND_IN);
  yield* checked(root).pipe(Effect.flip);
  const directory = path.join(root, path.dirname(LAUNCHER));
  yield* fs.writeFileString(path.join(directory, "question"), "");
  yield* TestClock.withLive(Effect.sleep(TIME_TO_ANSWER));
  const names = yield* fs.readDirectory(directory);
  const counts = {
    started: pipe(names, Arr.filter(Str.endsWith(".started")), Arr.length),
    alive: pipe(names, Arr.filter(Str.endsWith(".alive")), Arr.length),
  };
  deepStrictEqual(counts, { started: 3, alive: 0 });
});

layer(nodeLayer)("readsOf", (it) => {
  it.effect("fails with the words of fallow when it refuses the settings", () => tellsWhyRefused);

  it.effect("fails when a run ends without a readable report", () => failsWithoutAReport);

  it.effect("fails when fallow is killed", () => failsWhenKilled);

  it.effect("leaves no process behind when one run fails", () => stopsTheOthers);

  it.effect(
    "reads a long log and hides the variables that change what fallow checks",
    () => handsOnTheEnvironment,
  );
});
