import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { checkTool, commandOf } from "@r_masseater/vpa/run";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { Command } from "effect/cli";
import type { ChildProcessSpawner } from "effect/process";

import { commitlint } from "./index.ts";

/** @hime5 vpa-commitlint.test.index.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const repositoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, Services> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-commitlint-" });
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => fs.writeFileString(path.join(root, file), source),
      { concurrency: "unbounded" },
    );
    yield* run("git", ["init", "-q"], { cwd: root });
    return root;
  }).pipe(Effect.orDie);

/** @hime5 vpa-commitlint.test.index.identity */
const IDENTITY = ["-c", "user.name=test", "-c", "user.email=test@example.com"];

/** @hime5 vpa-commitlint.test.index.lints-by-its-key */
const lintsByItsKey = Effect.gen(function* lintsByItsKey() {
  const root = yield* repositoryWith({
    "vite.config.ts": 'export default { commitlint: { rules: { "type-empty": [2, "never"] } } };\n',
    "package.json": "{}\n",
  });
  yield* run("git", [...IDENTITY, "commit", "-q", "--allow-empty", "-m", "no type"], { cwd: root });
  const { commits, rules, findings } = yield* checkTool(commitlint(), root);
  const broken = pipe(
    findings,
    Arr.map(({ rule }) => rule),
  );
  deepStrictEqual({ commits, rules, broken }, { commits: 1, rules: 1, broken: ["type-empty"] });
}).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({})));

/** @hime5 vpa-commitlint.test.index.refuses-unknown-keys */
const refusesUnknownKeys = Effect.gen(function* refusesUnknownKeys() {
  const root = yield* repositoryWith({
    "vite.config.ts": "export default { commitlint: { rule: {} } };\n",
  });
  const { message } = yield* Effect.flip(checkTool(commitlint(), root));
  assertInclude(message, 'Expected a key of commitlint other than ignores\n  at ["rule"]');
});

/** @hime5 vpa-commitlint.test.index.strays */
const STRAYS = [
  { given: ["feat: one"], shown: "vpa-commitlint" },
  { given: ["--fix"], shown: "vpa-commitlint" },
  { given: ["file"], shown: "vpa-commitlint file" },
  { given: ["file", "one", "two"], shown: "vpa-commitlint file" },
  { given: ["file", "one", "--fix"], shown: "vpa-commitlint file" },
  { given: ["message"], shown: "vpa-commitlint message" },
  { given: ["message", "feat:", "one"], shown: "vpa-commitlint message" },
  { given: ["message", "feat: one", "--fix"], shown: "vpa-commitlint message" },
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

/** @hime5 vpa-commitlint.test.index.refuses-own-files */
const refusesOwnFiles = Effect.gen(function* refusesOwnFiles() {
  const root = yield* repositoryWith({
    "vite.config.ts": "export default {};\n",
    ".commitlintrc.json": "{}\n",
    "commitlint.config.js": "export default {};\n",
    "package.json": '{ "commitlint": {} }\n',
  });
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
  strictEqual(loaded, "commands.ts commitlint-tool.ts index.ts package.json settings.ts");
});

layer(platformLayer)("vpa-commitlint", (it) => {
  it.effect("lints the new commits by the rules of its key", () => lintsByItsKey);

  it.effect("refuses a key that commitlint does not know", () => refusesUnknownKeys);

  it.effect("refuses arguments that it would not look at", () => refusesStrayArguments);

  it.effect("refuses the settings that commitlint reads by itself", () => refusesOwnFiles);

  it.effect("runs each time, because git history is no input of a task", () => isNeverReplayed);

  it.effect("loads its settings alone until a check runs", () => loadsNoCheck);
});
