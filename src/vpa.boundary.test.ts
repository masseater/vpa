import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { betterleaks } from "@r_masseater/h56m/presets";
import { toJson } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Path,
  Predicate,
  Record as Rec,
  Ref,
  Sink,
  Stdio,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandError, CommandServices } from "#/command.ts";

import { runVpa } from "./vpa.ts";

/** @hime5 vite-plus-adopt.test.vpa.captured */
interface Captured {
  readonly exit: Exit.Exit<void, CommandError>;
  readonly output: string;
}

/** @hime5 vite-plus-adopt.test.vpa.history */
interface History {
  readonly files?: Readonly<Record<string, string>>;
  readonly commits?: readonly string[];
  readonly base?: string;
  readonly remoteRefs?: readonly (readonly string[])[];
}

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

/** @hime5 vite-plus-adopt.test.vpa.no-foo-rule */
const NO_FOO_RULE = lines(
  "module.exports = (context) => ({",
  "  [context.Syntax.Str](node) {",
  '    if (context.getSource(node).includes("foo")) {',
  '      context.report(node, new context.RuleError("foo is not allowed"));',
  "    }",
  "  },",
  "});",
);

const manifest = (dependencies: Readonly<Record<string, string>>): string =>
  toJson({ name: "fixture", dependencies });

/** @hime5 vite-plus-adopt.test.vpa.config */
const CONFIG = lines(
  "export default {",
  '  commitlint: { rules: { "type-empty": [2, "never"] } },',
  '  dependencyRules: { banned: { "use the stack": ["left-pad"] } },',
  `  h56m: { extend: { path: "${betterleaks}" }, ignoredSecrets: ["0".repeat(64)] },`,
  '  textlint: { ignores: ["skip/**"], rules: {} },',
  "};",
);

/** @hime5 vite-plus-adopt.test.vpa.repository */
const REPOSITORY = {
  "vite.config.ts": CONFIG,
  "package.json": manifest({}),
  "pnpm-workspace.yaml": lines("packages:", "  - libs/*"),
  "libs/a/package.json": manifest({ effect: "4.1.2" }),
  "docs/guide.md": "# Guide\n",
  "skip/notes.md": "#Notes\n",
};

/** @hime5 vite-plus-adopt.test.vpa.origin-main */
const ORIGIN_MAIN: readonly (readonly string[])[] = [
  ["update-ref", "refs/remotes/origin/main", "HEAD"],
];

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<
  string,
  never,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-" }).pipe(Effect.orDie);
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
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

const runGit = (
  root: string,
  args: readonly string[],
): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* git() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    yield* spawner.exitCode(ChildProcess.make("git", args, { cwd: root })).pipe(Effect.orDie);
  });

const commitEmpty = (
  root: string,
  message: string,
): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner> =>
  runGit(root, [
    "-c",
    "user.name=vite-plus-adopt",
    "-c",
    "user.email=vite-plus-adopt@example.com",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    message,
  ]);

const repositoryWith = ({
  files = {},
  commits = [],
  base = "feat: base",
  remoteRefs = ORIGIN_MAIN,
}: History = {}): Effect.Effect<string, never, CommandServices | Scope.Scope> =>
  Effect.gen(function* repository() {
    const root = yield* directoryWith({ ...REPOSITORY, ...files });
    yield* commitEmpty(root, base);
    yield* Effect.forEach(remoteRefs, (args) => runGit(root, args), { concurrency: 1 });
    yield* Effect.forEach(commits, (message) => commitEmpty(root, message), { concurrency: 1 });
    return root;
  });

const run = (
  root: string,
  args: readonly string[],
): Effect.Effect<Captured, never, CommandServices> =>
  Effect.gen(function* capture() {
    const written = yield* Ref.make<readonly (string | Uint8Array)[]>([]);
    const stdout = Sink.collect<string | Uint8Array>().pipe(
      Sink.mapEffect((chunks) => Ref.set(written, chunks)),
    );
    const stdio = Stdio.layerTest({
      stdout: () => stdout,
      stdin: Stream.make(new TextEncoder().encode("")),
    });
    const context = yield* Layer.build(stdio);
    const exit = yield* Effect.exit(runVpa(root, args).pipe(Effect.provideContext(context)));
    const chunks = yield* Ref.get(written);
    return { exit, output: pipe(chunks, Arr.filter(Predicate.isString), Arr.join("")) };
  }).pipe(Effect.scoped);

const statusLines = (output: string): readonly string[] =>
  pipe(
    Str.split(output, "\n"),
    Arr.filter((line) => Str.startsWith("✓ ")(line) || Str.startsWith("✗ ")(line)),
  );

const failedChecksOf = (output: string): readonly string[] =>
  pipe(statusLines(output), Arr.filter(Str.startsWith("✗ ")));

/** @hime5 vite-plus-adopt.test.vpa.passes-every-configured-check */
const passesEveryConfiguredCheck = Effect.gen(function* passesEveryConfiguredCheck() {
  const root = yield* repositoryWith({ commits: ["feat: second"] });
  const { exit, output } = yield* run(root, []);
  assertTrue(Exit.isSuccess(exit));
  deepStrictEqual(statusLines(output), ["✓ h56m", "✓ commitlint", "✓ dependencies", "✓ textlint"]);
});

/** @hime5 vite-plus-adopt.test.vpa.names-the-failing-checks */
const namesTheFailingChecks = Effect.gen(function* namesTheFailingChecks() {
  const root = yield* repositoryWith({
    files: { "libs/a/package.json": manifest({ "left-pad": "1.0.0" }) },
    commits: ["no type"],
  });
  const { exit, output } = yield* run(root, []);
  assertFalse(Exit.isSuccess(exit));
  const failed = failedChecksOf(output);
  deepStrictEqual(failed, ["✗ commitlint", "✗ dependencies"]);
  assertTrue(
    Str.includes(
      lines(
        "✗ dependencies",
        "  banned",
        "    libs/a/package.json  dependencies.left-pad is banned: use the stack",
      ),
    )(output),
  );
  assertTrue(Str.includes("  type-empty\n")(output));
  assertTrue(Str.includes(" no type  type may not be empty")(output));
});

/** @hime5 vite-plus-adopt.test.vpa.reports-config-files-left-outside */
const reportsConfigFilesLeftOutside = Effect.gen(function* reportsConfigFilesLeftOutside() {
  const root = yield* repositoryWith({
    files: {
      ".textlintrc.json": "{}\n",
      "docs/.fallowrc.jsonc": "{}\n",
      "package.json": toJson({ name: "fixture", commitlint: { extends: [] } }),
    },
  });
  const { exit, output } = yield* run(root, []);
  assertFalse(Exit.isSuccess(exit));
  deepStrictEqual(failedChecksOf(output), ["✗ commitlint", "✗ textlint"]);
  assertTrue(Str.includes("  config-outside-vite-config\n    .textlintrc.json  ")(output));
  assertFalse(Str.includes("docs/.fallowrc.jsonc")(output));
  assertTrue(Str.includes("    package.json  The `commitlint` field")(output));
});

/** @hime5 vite-plus-adopt.test.vpa.source-config */
const SOURCE_CONFIG = lines(
  'export default { textlint: { rules: {}, sources: [{ files: ["notes/**/*.txt"],',
  '  rules: { "no-foo": true } }] } };',
);

/** @hime5 vite-plus-adopt.test.vpa.lints-the-configured-sources */
const lintsTheConfiguredSources = Effect.gen(function* lintsTheConfiguredSources() {
  const root = yield* repositoryWith({
    files: {
      "vite.config.ts": SOURCE_CONFIG,
      "node_modules/textlint-rule-no-foo/package.json": toJson({
        name: "textlint-rule-no-foo",
        main: "index.js",
      }),
      "node_modules/textlint-rule-no-foo/index.js": NO_FOO_RULE,
      "notes/deep/a.txt": "This line says foo.\n",
      "docs/foo.md": "# Foo\n\nThis line says foo.\n",
    },
  });
  const { exit, output } = yield* run(root, []);
  assertFalse(Exit.isSuccess(exit));
  deepStrictEqual(failedChecksOf(output), ["✗ textlint"]);
  assertTrue(Str.includes("notes/deep/a.txt")(output));
  assertFalse(Str.includes("docs/foo.md")(output));
});

/** @hime5 vite-plus-adopt.test.vpa.lints-the-commit-message-file */
const lintsTheCommitMessageFile = Effect.gen(function* lintsTheCommitMessageFile() {
  const root = yield* repositoryWith({ files: { GOOD_MSG: "feat: add\n", BAD_MSG: "no type\n" } });
  const results = yield* Effect.forEach(
    [
      ["--commit-msg", `${root}/GOOD_MSG`],
      ["--commit-msg", `${root}/BAD_MSG`],
      ["--commit-msg"],
      ["--other"],
    ],
    (args) => run(root, args),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      results,
      Arr.map(({ exit }) => Exit.isSuccess(exit)),
    ),
    [true, false, false, false],
  );
});

/** @hime5 vite-plus-adopt.test.vpa.lints-a-given-message */
const lintsAGivenMessage = Effect.gen(function* lintsAGivenMessage() {
  const root = yield* repositoryWith();
  const results = yield* Effect.forEach(
    [["--message", "feat: add (#7)"], ["--message", "no type (#7)"], ["--message"]],
    (args) => run(root, args),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      results,
      Arr.map(({ exit }) => Exit.isSuccess(exit)),
    ),
    [true, false, false],
  );
});

layer(fixtureLayer)("vpa", (it) => {
  it.effect(
    "runs every check configured in vite.config.ts and passes",
    () => passesEveryConfiguredCheck,
  );

  it.effect(
    "reports each failing check by name, then its findings by rule and file",
    () => namesTheFailingChecks,
  );

  it.effect(
    "reports the config files left outside vite.config.ts of the tools it configures",
    () => reportsConfigFilesLeftOutside,
  );

  it.effect("lints a commit message file for the commit-msg hook", () => lintsTheCommitMessageFile);

  it.effect("lints a message given on the command line", () => lintsAGivenMessage);

  it.effect("lints the files of each textlint source", () => lintsTheConfiguredSources);
});
