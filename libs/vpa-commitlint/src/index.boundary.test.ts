import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { checkTool, commandOf } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str } from "effect";
import { Command } from "effect/cli";

import { commitlint } from "./index.ts";

/** @hime5 vpa-commitlint.test.index.strays */
const STRAYS = [
  { given: ["feat: one"], shown: "vpa-commitlint" },
  { given: ["--fix"], shown: "vpa-commitlint" },
  { given: ["file"], shown: "vpa-commitlint file" },
  { given: ["file", "one", "two"], shown: "vpa-commitlint file" },
  { given: ["message"], shown: "vpa-commitlint message" },
  { given: ["message", "feat:", "one"], shown: "vpa-commitlint message" },
];

/** @hime5 vpa-commitlint.test.index.refuses-stray-arguments */
const refusesStrayArguments = Effect.gen(function* refuses() {
  const runWith = Command.runWith(commandOf(commitlint()), { version: "0.0.0" });
  const refused = yield* Effect.forEach(
    STRAYS,
    ({ given }) =>
      runWith(given).pipe(
        Effect.as("nothing"),
        Effect.catchTag("ShowHelp", ({ commandPath }) =>
          Effect.succeed(Arr.join(commandPath, " ")),
        ),
        Effect.map((shown) => ({ given, shown })),
      ),
    { concurrency: 1 },
  );
  deepStrictEqual(refused, STRAYS);
});

/** @hime5 vpa-commitlint.test.index.own-files */
const OWN_FILES = {
  "vite.config.ts": "export default {};\n",
  ".commitlintrc.json": "{}\n",
  "commitlint.config.js": "export default {};\n",
  "package.json": '{ "commitlint": {} }\n',
};

/** @hime5 vpa-commitlint.test.index.refuses-own-files */
const refusesOwnFiles = Effect.gen(function* refusesOwnFiles() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-commitlint-" });
  yield* Effect.forEach(
    Rec.toEntries(OWN_FILES),
    ([file, source]) => fs.writeFileString(path.join(root, file), source),
    { concurrency: "unbounded" },
  );
  yield* run("git", ["init", "-q"], { cwd: root });
  const { message } = yield* Effect.flip(checkTool(commitlint(), root));
  deepStrictEqual(Str.split(message, "\n"), [
    "vite.config.ts の外に設定がある。必要なものを vite.config.ts の commitlint に移して消す",
    "  .commitlintrc.json",
    "  commitlint.config.js",
    "  package.json の commitlint",
  ]);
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

  it.effect("refuses the settings that commitlint reads by itself", () => refusesOwnFiles);

  it.effect("runs each time, because git history is no input of a task", () => isNeverReplayed);

  it.effect("loads its settings alone until a check runs", () => loadsNoCheck);
});
