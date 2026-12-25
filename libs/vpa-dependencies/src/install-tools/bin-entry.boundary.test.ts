import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Effect, FileSystem, Path, Record as Rec } from "effect";
import type { Layer, PlatformError, Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { launcherOf } from "./bin-entry.ts";

/** @hime5 vpa-dependencies.test.bin-entry.fixture-services */
type FixtureServices = Layer.Success<typeof fixtureLayer> | Scope.Scope;

/** @hime5 vpa-dependencies.test.bin-entry.end */
interface End {
  readonly code: number;
  readonly isMarked: boolean;
}

/** @hime5 vpa-dependencies.test.bin-entry.failed */
const FAILED: End = { code: 7, isMarked: false };

/** @hime5 vpa-dependencies.test.bin-entry.tool */
const TOOL = String.raw`.\tool.cmd`;

/** @hime5 vpa-dependencies.test.bin-entry.mark */
const MARK = String.raw`.\mark.cmd`;

/** @hime5 vpa-dependencies.test.bin-entry.replacing */
const REPLACING = `require("node:fs").renameSync("next.cmd", "tool.cmd");
process.exit(${FAILED.code});
`;

/** @hime5 vpa-dependencies.test.bin-entry.files */
const FILES: Readonly<Record<string, string>> = {
  "fail.cjs": `process.exit(${FAILED.code});\n`,
  "mark.cmd": "@echo marked > marked\r\n",
  "next.cmd": launcherOf(`${process.execPath}.new`),
  "pass.cjs": "process.exit(0);\n",
  "replace.cjs": REPLACING,
  "tool.cmd": launcherOf(process.execPath),
};

const endOf = (
  words: readonly string[],
  env: Readonly<Record<string, string>>,
): Effect.Effect<End, PlatformError.PlatformError, FixtureServices> =>
  Effect.gen(function* end() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" });
    yield* Effect.forEach(
      Rec.toEntries(FILES),
      ([name, text]) => fs.writeFileString(path.join(cwd, name), text),
      { concurrency: 1 },
    );
    const code = yield* spawner.exitCode(
      ChildProcess.make("cmd.exe", ["/d", "/c", ...words], { cwd, env, extendEnv: true }),
    );
    return { code, isMarked: yield* fs.exists(path.join(cwd, "marked")) };
  });

/** @hime5 vpa-dependencies.test.bin-entry.runs-nothing-else */
const runsNothingElse = Effect.gen(function* runsNothingElse() {
  const replaced = yield* endOf([TOOL, MARK], {
    NODE_OPTIONS: "--require ./replace.cjs",
  });
  deepStrictEqual(replaced, FAILED);
});

/** @hime5 vpa-dependencies.test.bin-entry.hands-the-code-over */
const handsTheCodeOver = Effect.gen(function* handsTheCodeOver() {
  const failed = yield* endOf([TOOL, "fail.cjs", "&&", MARK], {});
  const passed = yield* endOf([TOOL, "pass.cjs", "&&", MARK], {});
  deepStrictEqual({ failed, passed }, { failed: FAILED, passed: { code: 0, isMarked: true } });
});

layer(fixtureLayer)("the entry of a tool in node_modules/.bin", (it) => {
  it.effect.runIf(process.platform === "win32")(
    "runs nothing else when an install replaces it while the tool runs",
    () => runsNothingElse,
  );

  it.effect.runIf(process.platform === "win32")(
    "gives the exit code of the tool to the command line that runs it",
    () => handsTheCodeOver,
  );
});
