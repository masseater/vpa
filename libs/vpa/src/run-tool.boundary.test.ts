import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Ref,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { Argument, Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { Outcome } from "./diagnostic.ts";
import { loadConfig } from "./load-settings.ts";
import { checkTool, commandLineOf, fixTool } from "./run-tool.ts";
import { defineTool, registeredTool } from "./tool.ts";
import type { ToolContext, ToolServices } from "./tool.ts";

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
  check: checkWords,
});

/** @hime5 vpa.test.run-tool.greeted */
const greeted = Ref.makeUnsafe<readonly string[]>([]);

/** @hime5 vpa.test.run-tool.name */
const name = Argument.String("name");

/** @hime5 vpa.test.run-tool.greet */
const greet = Command.make("greet", { name }, (input) =>
  Ref.update(greeted, Arr.append(input.name)),
);

/** @hime5 vpa.test.run-tool.greeter */
const greeter = defineTool({
  key: "greeter",
  manifest: { name: "@vpa-test/greeter", version: "0.0.0" },
  module: import.meta.url,
  settings: SettingsSchema,
  check: checkWords,
  cli: (command, commands) => command.pipe(Command.withSubcommands([...commands, greet])),
});

/** @hime5 vpa.test.run-tool.checked */
const checked = Ref.makeUnsafe<readonly string[]>([]);

const checkedAs = (command: string) => (): Effect.Effect<Outcome> =>
  Ref.update(checked, Arr.append(command)).pipe(Effect.as({ findings: [] }));

/** @hime5 vpa.test.run-tool.recorder */
const recorder = defineTool({
  key: "recorder",
  manifest: { name: "@vpa-test/recorder", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  check: checkedAs("recorder"),
  commands: { staged: { description: "Records a run", run: checkedAs("staged") } },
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

/** @hime5 vpa.test.run-tool.text-file */
const TEXT_FILE = "text.md";

/** @hime5 vpa.test.run-tool.mark */
const MARK = "\uFEFF";

const replaced = (
  text: string,
  word: string,
  replacement: string,
): readonly Outcome["findings"][number][] =>
  pipe(
    text,
    Str.indexOf(word),
    Option.map((index): Outcome["findings"][number] => ({
      rule: `no-${word}`,
      file: TEXT_FILE,
      message: word,
      fix: { range: [index, index + word.length], text: replacement },
    })),
    Option.toArray,
  );

const checkText = ({
  root,
}: ToolContext<unknown>): Effect.Effect<Outcome, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* checkTextFile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const read = yield* fs.readFileString(path.join(root, TEXT_FILE)).pipe(Effect.orDie);
    const text = pipe(read, Str.replace(MARK, ""));
    return {
      files: ONE_RULE,
      findings: [
        ...replaced(text, "aa", "b"),
        ...replaced(text, "bb", "c"),
        ...replaced(text, "xy", "1"),
        ...replaced(text, "yz", "2"),
        ...replaced(text, "flip", "flop"),
        ...replaced(text, "flop", "flip"),
        ...pipe(
          [{ rule: "keep", file: TEXT_FILE, message: "keep" }],
          Arr.filter(({ message }) => Str.includes(message)(text)),
        ),
      ],
    };
  });

/** @hime5 vpa.test.run-tool.texts */
const texts = defineTool({
  key: "texts",
  manifest: { name: "@vpa-test/texts", version: "0.0.0" },
  module: import.meta.url,
  settings: Schema.Struct({}),
  check: checkText,
});

const fixedFrom = (
  text: string,
): Effect.Effect<
  { readonly text: string; readonly left: readonly string[] },
  never,
  FixtureServices | ToolServices
> =>
  Effect.gen(function* fixed() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* directoryWith({
      "vite.config.ts": "export default {};\n",
      [TEXT_FILE]: text,
    });
    const { findings } = yield* fixTool(texts, root);
    const bytes = yield* fs.readFile(path.join(root, TEXT_FILE));
    return {
      text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes),
      left: pipe(
        findings,
        Arr.map(({ message }) => message),
      ),
    };
  }).pipe(Effect.orDie);

/** @hime5 vpa.test.run-tool.fixes-until-clean */
const fixesUntilClean = Effect.gen(function* fixesUntilClean() {
  const fixed = yield* fixedFrom(`${MARK}あ aaaa 😀 xyz keep`);
  deepStrictEqual(fixed, { text: `${MARK}あ c 😀 1z keep`, left: ["keep"] });
});

/** @hime5 vpa.test.run-tool.stops-fixing */
const stopsFixing = Effect.gen(function* stopsFixing() {
  const fixed = yield* fixedFrom("flip");
  deepStrictEqual(fixed, { text: "flip", left: ["flip"] });
});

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

/** @hime5 vpa.test.run-tool.rejects-no-files */
const rejectsNoFiles = Effect.gen(function* rejectsNoFiles() {
  const message = yield* failureOf({ "vite.config.ts": configOf("{ words: [] }") });
  assertTrue(Str.includes("0 件")(message));
});

/** @hime5 vpa.test.run-tool.rejects-missing-config */
const rejectsMissingConfig = Effect.gen(function* rejectsMissingConfig() {
  const root = yield* directoryWith({});
  const error = yield* loadConfig(root).pipe(Effect.flip);
  deepStrictEqual(error.kind, "config-missing");
});

/** @hime5 vpa.test.run-tool.runs-subcommands */
const runsSubcommands = Effect.gen(function* runsSubcommands() {
  const tool = yield* Effect.fromOption(registeredTool(greeter.key));
  yield* Command.runWith(commandLineOf(tool), { version: "0.0.0" })(["greet", "world"]);
  const names = yield* Ref.get(greeted);
  deepStrictEqual(names, ["world"]);
});

/** @hime5 vpa.test.run-tool.checks-without-fix */
const checksWithoutFix = Effect.gen(function* checksWithoutFix() {
  const tool = yield* Effect.fromOption(registeredTool(recorder.key));
  const run = Command.runWith(commandLineOf(tool), { version: "0.0.0" });
  yield* run([]);
  yield* run(["staged"]);
  const names = yield* Ref.get(checked);
  deepStrictEqual(names, ["recorder", "staged"]);
});

layer(fixtureLayer)("running a tool", (it) => {
  it.effect("runs a subcommand that the tool brings with its own arguments", () =>
    Effect.orDie(runsSubcommands),
  );

  it.effect("checks from the command line without --fix", () => Effect.orDie(checksWithoutFix));

  it.effect("reports what the check of the tool finds", () => Effect.scoped(reportsFindings));

  it.effect("applies fixes that do not overlap and checks again until none is left", () =>
    Effect.scoped(fixesUntilClean),
  );

  it.effect("stops when the fixes of two rules undo each other", () => Effect.scoped(stopsFixing));

  it.effect("fails when the settings do not match the schema of the tool", () =>
    Effect.scoped(rejectsMismatchedSettings),
  );

  it.effect("fails when a config file of the tool sits outside vite.config.ts", () =>
    Effect.scoped(rejectsConfigFiles),
  );

  it.effect("fails when the check inspects no file", () => Effect.scoped(rejectsNoFiles));

  it.effect("fails when the directory has no vite.config", () =>
    Effect.scoped(rejectsMissingConfig),
  );
});
