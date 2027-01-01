import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { defineTool } from "#/define-tool/index.ts";
import type { ToolContext, ToolServices } from "#/define-tool/index.ts";
import type { Outcome } from "#/diagnostic.ts";
import { loadConfig } from "#/load-settings/index.ts";

import { checkTool, fixTool } from "./run-tool.ts";

/** @hime5 vpa.test.run-tool.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa.test.run-tool.one-rule */
const ONE_RULE = 1;

/** @hime5 vpa.test.run-tool.settings */
const SettingsSchema = Schema.Struct({ words: Schema.Array(Schema.String) });

/** @hime5 vpa.test.run-tool.banned */
const BANNED = "bad";

const checkWords = ({
  settings,
}: ToolContext<typeof SettingsSchema.Type>): Effect.Effect<Outcome> =>
  Effect.succeed({
    files: settings.words.length,
    rules: ONE_RULE,
    findings: pipe(
      settings.words,
      Arr.filter((word) => word === BANNED),
      Arr.map((word) => ({ rule: "no-bad", file: "vite.config.ts", message: word })),
    ),
  });

/** @hime5 vpa.test.run-tool.words */
const words = defineTool({
  key: "words",
  manifest: { name: "@vpa-test/words", version: "0.0.0" },
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: [".wordsrc"],
  ownManifestKeys: ["words"],
  takes: "pathspecs",
  fixes: false,
  check: checkWords,
});

const configOf = (settings: string): string => `export default { words: ${settings} };\n`;

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-" }).pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => fs.writeFileString(path.join(root, file), source),
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

const checkWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<
  Outcome,
  Effect.Error<ReturnType<typeof checkTool>>,
  FixtureServices | ToolServices
> => directoryWith(files).pipe(Effect.flatMap((root) => checkTool(words, root)));

const failureOf = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices | ToolServices> =>
  checkWith(files).pipe(
    Effect.flip,
    Effect.map(({ message }) => message),
    Effect.orDie,
  );

/** @hime5 vpa.test.run-tool.reports-findings */
const reportsFindings = Effect.gen(function* reportsFindings() {
  const outcome = yield* checkWith({ "vite.config.ts": configOf('{ words: ["good", "bad"] }') });
  deepStrictEqual(
    pipe(
      outcome.findings,
      Arr.map(({ message }) => message),
    ),
    [BANNED],
  );
});

/** @hime5 vpa.test.run-tool.asks-for-its-key */
const asksForItsKey = Effect.gen(function* asksForItsKey() {
  const outcome = yield* checkWith({
    "vite.config.ts": `import { requestedKey } from "${import.meta.resolve("#/load-settings/index.ts")}";
${configOf('{ words: requestedKey().value === "words" ? ["bad"] : ["good"] }')}`,
  });
  deepStrictEqual(outcome.findings.length, ONE_RULE);
});

/** @hime5 vpa.test.run-tool.rejects-mismatched-settings */
const rejectsMismatchedSettings = Effect.gen(function* rejectsMismatchedSettings() {
  const message = yield* failureOf({ "vite.config.ts": configOf("{ words: 1 }") });
  assertTrue(Str.includes("words の形が合わない")(message));
});

/** @hime5 vpa.test.run-tool.rejects-config-files */
const rejectsConfigFiles = Effect.gen(function* rejectsConfigFiles() {
  const message = yield* failureOf({
    "vite.config.ts": configOf('{ words: ["good"] }'),
    ".wordsrc": "{}\n",
  });
  assertTrue(Str.includes(".wordsrc")(message));
});

/** @hime5 vpa.test.run-tool.rejects-manifest-keys */
const rejectsManifestKeys = Effect.gen(function* rejectsManifestKeys() {
  const config = { "vite.config.ts": configOf('{ words: ["good"] }') };
  const message = yield* failureOf({ ...config, "package.json": '{ "words": {} }\n' });
  const { findings } = yield* checkWith({ ...config, "package.json": '{ "name": "words" }\n' });
  assertTrue(Str.includes("package.json の words")(message));
  deepStrictEqual(findings, []);
});

/** @hime5 vpa.test.run-tool.counts */
const COUNTS = ["files", "packages", "rules", "commits"] as const;

/** @hime5 vpa.test.run-tool.idle */
const idle = defineTool({
  key: "idle",
  manifest: { name: "@vpa-test/idle", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Literals(COUNTS),
  takes: "nothing",
  fixes: false,
  check: ({ settings }) => Effect.succeed({ findings: [], [settings]: 0 }),
});

const idleWith = (count: string): Effect.Effect<string, never, FixtureServices | ToolServices> =>
  directoryWith({ "vite.config.ts": `export default { idle: "${count}" };\n` }).pipe(
    Effect.flatMap((root) => checkTool(idle, root)),
    Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "passes" }),
  );

/** @hime5 vpa.test.run-tool.rejects-a-check-of-nothing */
const rejectsACheckOfNothing = Effect.gen(function* rejectsNothing() {
  const told = yield* Effect.forEach(COUNTS, idleWith, { concurrency: 1 });
  deepStrictEqual(told, [
    "検査するファイルが 0 件\n  vite.config.ts の idle を確かめる",
    "検査するパッケージが 0 個\n  vite.config.ts の idle を確かめる",
    "有効なルールが 0 個\n  vite.config.ts の idle を確かめる",
    "passes",
  ]);
});

/** @hime5 vpa.test.run-tool.rejects-missing-config */
const rejectsMissingConfig = Effect.gen(function* rejectsMissingConfig() {
  const root = yield* directoryWith({});
  const error = yield* loadConfig(root).pipe(Effect.flip);
  deepStrictEqual(error.kind, "config-missing");
});

/** @hime5 vpa.test.run-tool.staged-words */
const stagedWords = defineTool({
  key: "stagedWords",
  manifest: { name: "@vpa-test/staged-words", version: "0.0.0" },
  module: import.meta.url,
  settings: SettingsSchema,
  takes: "nothing",
  fixes: false,
  check: checkWords,
});

/** @hime5 vpa.test.run-tool.refuses-what-is-not-declared */
const refusesWhatIsNotDeclared = Effect.gen(function* refusesWhatIsNotDeclared() {
  const root = yield* directoryWith({ "vite.config.ts": configOf('{ words: ["good"] }') });
  const refused = yield* Effect.forEach(
    [checkTool(stagedWords, root, ["docs"]), fixTool(stagedWords, root), fixTool(words, root)],
    (run) => Effect.flip(run),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      refused,
      Arr.map(({ message }) => message),
    ),
    ["引数は取らない\n  docs", "指摘を直す機能は無い", "指摘を直す機能は無い"],
  );
});

layer(fixtureLayer)("running a tool", (it) => {
  it.effect("reports what the check of the tool finds", () => Effect.scoped(reportsFindings));

  it.effect("lets the config build only the key of the tool", () => Effect.scoped(asksForItsKey));

  it.effect("fails when the settings do not match the schema of the tool", () =>
    Effect.scoped(rejectsMismatchedSettings),
  );

  it.effect("fails when a config file of the tool sits outside vite.config.ts", () =>
    Effect.scoped(rejectsConfigFiles),
  );

  it.effect("fails when package.json has a key of the tool", () =>
    rejectsManifestKeys.pipe(Effect.scoped, Effect.orDie),
  );

  it.effect("fails when the check looked at no file or package, or had no rule", () =>
    Effect.scoped(rejectsACheckOfNothing),
  );

  it.effect("refuses arguments and fixes that the tool does not declare", () =>
    refusesWhatIsNotDeclared.pipe(Effect.scoped, Effect.orDie),
  );

  it.effect("fails when the directory has no vite.config", () =>
    Effect.scoped(rejectsMissingConfig),
  );
});
