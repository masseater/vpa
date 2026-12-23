import { layer as fileSystemLayer } from "@effect/platform-node/NodeFileSystem";
import { layer as pathLayer } from "@effect/platform-node/NodePath";
import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  PlatformError,
  Record as Rec,
  Sink,
  Stream,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { fallowCheck } from "./fallow-check.ts";

/** @hime5 vpa-fallow.test.fallow-check.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const filesIn = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FileSystem.FileSystem | Path.Path | Scope.Scope> =>
  Effect.gen(function* writtenFiles() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-fallow-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    return root;
  });

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* filesIn(files);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

/** @hime5 vpa-fallow.test.fallow-check.project */
const PROJECT = {
  "package.json": toJson({ name: "fixture", type: "module", main: "src/index.ts" }),
  "src/index.ts": "export const used = 1;\n",
  "src/orphan.ts": "export const orphan = 2;\n",
};

/** @hime5 vpa-fallow.test.fallow-check.reports-each-finding */
const reportsEachFindingByRuleAndFile = Effect.gen(function* reportsEachFindingByRuleAndFile() {
  const root = yield* directoryWith(PROJECT);
  const report = yield* fallowCheck({
    key: "fallow",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  assertTrue(Arr.isReadonlyArrayNonEmpty(report.findings));
  deepStrictEqual(
    pipe(
      report.findings,
      Arr.filter(({ rule }) => rule === "fallow/unused-file"),
      Arr.map(({ file }) => file),
      Arr.dedupe,
    ),
    ["src/orphan.ts"],
  );
});

/** @hime5 vpa-fallow.test.fallow-check.passes-when-clean */
const passesWhenFallowExitsCleanly = Effect.gen(function* passesWhenFallowExitsCleanly() {
  const root = yield* directoryWith({
    "package.json": PROJECT["package.json"],
    "src/index.ts": PROJECT["src/index.ts"],
  });
  const report = yield* fallowCheck({
    key: "fallow",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  deepStrictEqual(report.findings, []);
});

const totalOf = (name: string): string =>
  Arr.join(
    [
      `export const ${name} = (prices: number[], rates: number[]): number => {`,
      "  let total = 0;",
      "  for (const [index, price] of prices.entries()) {",
      "    const rate = rates[index] ?? 1;",
      "    const taxed = price * rate + Math.max(price, rate);",
      "    total += Math.round(taxed * 100) / 100;",
      "    total -= Math.min(price, rate) * 2;",
      "    total += Math.abs(taxed - price) + Math.sqrt(rate);",
      "  }",
      "  return total;",
      "};",
      "",
    ],
    "\n",
  );

/** @hime5 vpa-fallow.test.fallow-check.names-the-clones */
const namesTheClones = Effect.gen(function* namesTheClones() {
  const root = yield* directoryWith({
    "package.json": PROJECT["package.json"],
    "src/index.ts": 'export { cart } from "./cart.ts";\nexport { order } from "./order.ts";\n',
    "src/cart.ts": totalOf("cart"),
    "src/order.ts": totalOf("order"),
  });
  const report = yield* fallowCheck({
    key: "fallow",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  deepStrictEqual(
    pipe(
      report.findings,
      Arr.map(({ rule, file }) => `${file} ${rule}`),
    ),
    ["src/cart.ts fallow/code-duplication", "src/order.ts fallow/code-duplication"],
  );
});

/** @hime5 vpa-fallow.test.fallow-check.missing-fallow-layer */
const missingFallowLayer = Layer.mergeAll(
  fileSystemLayer,
  pathLayer,
  Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make(() =>
      Effect.fail(
        PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" }),
      ),
    ),
  ),
);

/** @hime5 vpa-fallow.test.fallow-check.reports-missing-fallow */
const reportsMissingFallow = Effect.gen(function* reportsMissingFallow() {
  const root = yield* filesIn(PROJECT);
  const report = yield* fallowCheck({
    key: "fallow",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  deepStrictEqual(
    pipe(
      report.findings,
      Arr.map(({ rule, file }) => ({ rule, file })),
    ),
    [{ rule: "not-installed", file: "package.json" }],
  );
});

/** @hime5 vpa-fallow.test.fallow-check.partial-sarif */
const PARTIAL_SARIF = toJson({
  runs: [
    {
      results: [],
      invocations: [
        {
          toolExecutionNotifications: [
            {
              message: { text: "Type-aware type-coupling was partial" },
              properties: { reasonCode: "project-error", actions: ["Fix the project."] },
            },
          ],
        },
      ],
    },
  ],
});

/** @hime5 vpa-fallow.test.fallow-check.mixed-sarif */
const MIXED_SARIF = toJson({
  runs: [
    {
      results: [
        { ruleId: "fallow/unused-file", level: "error", message: { text: "unused" } },
        { ruleId: "fallow/refactoring-target", level: "warning", message: { text: "split it" } },
        { ruleId: "fallow/hotspot", level: "note", message: { text: "changes often" } },
      ],
      invocations: [
        {
          toolExecutionNotifications: [
            {
              message: { text: "Type-aware symbol-use was partial" },
              properties: { reasonCode: Option.getOrNull(Option.none()), actions: [] },
            },
          ],
        },
      ],
    },
  ],
});

/** @hime5 vpa-fallow.test.fallow-check.failed-code */
const FAILED_CODE = 1;

/** @hime5 vpa-fallow.test.fallow-check.process-id */
const PROCESS_ID = 4242;

/** @hime5 vpa-fallow.test.fallow-check.failed */
const FAILED = ChildProcessSpawner.ExitCode(FAILED_CODE);

const failedProcess = (output: string): ChildProcessSpawner.ChildProcessHandle => {
  const stdout = Stream.succeed(new TextEncoder().encode(output));
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(PROCESS_ID),
    exitCode: Effect.succeed(FAILED),
    exitStatus: Effect.succeed({ _tag: "Exited", code: FAILED }),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout,
    stderr: Stream.empty,
    all: stdout,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  });
};

const fallowPrinting = (
  sarif: string,
): Layer.Layer<ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path> =>
  Layer.mergeAll(
    fileSystemLayer,
    pathLayer,
    Layer.succeed(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make(() => Effect.succeed(failedProcess(sarif))),
    ),
  );

/** @hime5 vpa-fallow.test.fallow-check.leaves-out-advice */
const leavesOutAdvice = Effect.gen(function* leavesOutAdvice() {
  const root = yield* filesIn(PROJECT);
  const report = yield* fallowCheck({
    key: "fallow",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  deepStrictEqual(
    pipe(
      report.findings,
      Arr.map(({ rule }) => rule),
      Arr.dedupe,
    ),
    ["fallow/unused-file"],
  );
});

/** @hime5 vpa-fallow.test.fallow-check.reports-partial-analysis */
const reportsPartialAnalysis = Effect.gen(function* reportsPartialAnalysis() {
  const root = yield* filesIn(PROJECT);
  const report = yield* fallowCheck({
    key: "fallow",
    root,
    configFiles: [],
    settings: {},
    arguments: [],
  });
  deepStrictEqual(
    Arr.dedupeWith(report.findings, (left, right) => left.message === right.message),
    [
      {
        rule: "project-error",
        file: ".",
        message: "Type-aware type-coupling was partial Fix the project.",
      },
    ],
  );
});

layer(fixtureLayer)("fallowCheck", (it) => {
  it.effect(
    "reports each fallow finding with its rule and file",
    () => reportsEachFindingByRuleAndFile,
  );

  it.effect("names the clones that failed the run as warnings", () => namesTheClones);

  it.effect("passes when fallow exits cleanly", () => passesWhenFallowExitsCleanly);
});

layer(missingFallowLayer)("fallowCheck without fallow", (it) => {
  it.effect("reports a missing fallow as a finding", () => reportsMissingFallow);
});

layer(fallowPrinting(PARTIAL_SARIF))("fallowCheck with a partial analysis", (it) => {
  it.effect("reports why fallow could not analyze the types", () => reportsPartialAnalysis);
});

layer(fallowPrinting(MIXED_SARIF))("fallowCheck with advice next to a failure", (it) => {
  it.effect("reports only what failed the run", () => leavesOutAdvice);
});
