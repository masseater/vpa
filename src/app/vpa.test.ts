import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Effect, Exit, FileSystem, Array as Arr, String as Str, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandServices } from "#/shared/lib/command.ts";
import { NO_FOO_RULE, commitEmpty, lines, runGit } from "#/shared/lib/fixture.test.support.ts";
import { toJson } from "#/shared/lib/json.ts";

import {
  failedChecksOf,
  manifest,
  repositoryWith,
  run,
  runPiped,
  statusLines,
} from "./vpa.test.support.ts";

const LEAK = Arr.join(["AKIA", "Z7XQ2JN4VBD3KPLM"], "");

const passesEveryConfiguredCheck = Effect.gen(function* passesEveryConfiguredCheck() {
  const root = yield* repositoryWith({ commits: ["feat: second"] });
  const { exit, output } = yield* run(root, []);
  assertTrue(Exit.isSuccess(exit));
  deepStrictEqual(statusLines(output), ["✓ h56m", "✓ commitlint", "✓ dependencies", "✓ textlint"]);
});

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

const runsTheChosenChecks = Effect.gen(function* runsTheChosenChecks() {
  const root = yield* repositoryWith({
    files: { "libs/a/package.json": manifest({ "left-pad": "1.0.0" }) },
  });
  const only = yield* run(root, ["--check", "textlint"]);
  const skipped = yield* run(root, ["--skip", "dependencies"]);
  const chosen = yield* run(root, ["--check", "dependencies"]);
  assertTrue(Exit.isSuccess(only.exit));
  deepStrictEqual(statusLines(only.output), ["✓ textlint"]);
  assertTrue(Exit.isSuccess(skipped.exit));
  assertFalse(Str.includes("dependencies")(skipped.output));
  deepStrictEqual(failedChecksOf(chosen.output), ["✗ dependencies"]);
});

const SOURCE_CONFIG = lines(
  'export default { textlint: { rules: {}, sources: [{ files: ["notes/**/*.txt"],',
  '  rules: { "no-foo": true } }] } };',
);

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

const SHA_LENGTH = 40;
const ZERO = pipe("0", Str.repeat(SHA_LENGTH));

const refusesRefsOtherThanHead = Effect.gen(function* refusesRefsOtherThanHead() {
  const root = yield* repositoryWith({ commits: ["feat: lower", "feat: upper"] });
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const shaOf = (rev: string): Effect.Effect<string> =>
    spawner
      .string(ChildProcess.make("git", ["rev-parse", rev], { cwd: root }))
      .pipe(Effect.map(Str.trim), Effect.orDie);
  const head = yield* shaOf("HEAD");
  const lower = yield* shaOf("HEAD~1");
  const results = yield* Effect.forEach(
    [
      `refs/heads/upper ${head} refs/heads/upper ${ZERO}\n`,
      `refs/heads/upper ${head} refs/heads/upper ${ZERO}\nrefs/heads/lower ${lower} refs/heads/lower ${ZERO}\n`,
      `(delete) ${ZERO} refs/heads/old ${lower}\nrefs/tags/v1 ${lower} refs/tags/v1 ${ZERO}\n`,
      "",
    ],
    (stdin) => runPiped(stdin)(root, ["--pre-push"]),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      results,
      Arr.map(({ exit }) => Exit.isSuccess(exit)),
    ),
    [true, false, true, true],
  );
});

const withAheadRemote = (root: string): Effect.Effect<void, never, CommandServices | Scope.Scope> =>
  Effect.gen(function* aheadRemote() {
    const fs = yield* FileSystem.FileSystem;
    const parent = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-remote-" }).pipe(Effect.orDie);
    yield* runGit(parent, ["clone", "-q", "--bare", root, "remote.git"]);
    yield* runGit(parent, ["clone", "-q", "remote.git", "other"]);
    yield* commitEmpty(`${parent}/other`, "feat: other");
    yield* runGit(`${parent}/other`, ["push", "-q", "origin", "HEAD"]);
    yield* runGit(root, ["remote", "add", "origin", `${parent}/remote.git`]);
  });

const skipsTheMergeWithoutABranchUpdate = Effect.gen(function* skipsTheMerge() {
  const root = yield* repositoryWith({ remoteRefs: [] });
  yield* withAheadRemote(root);
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const head = spawner
    .string(ChildProcess.make("git", ["rev-parse", "HEAD"], { cwd: root }))
    .pipe(Effect.orDie);
  const before = yield* head;
  const { exit } = yield* runPiped(`(delete) ${ZERO} refs/heads/old ${ZERO}\n`)(root, [
    "--pre-push",
  ]);
  const after = yield* head;
  assertTrue(Exit.isSuccess(exit));
  deepStrictEqual(after, before);
});

const scansTheStagedChanges = Effect.gen(function* scansTheStagedChanges() {
  const root = yield* repositoryWith({
    files: { "clean.txt": "hello\n", "leak.txt": `${LEAK}\n` },
  });
  yield* runGit(root, ["add", "clean.txt"]);
  const clean = yield* run(root, ["--staged"]);
  yield* runGit(root, ["add", "leak.txt"]);
  const leaked = yield* run(root, ["--staged"]);
  assertTrue(Exit.isSuccess(clean.exit));
  assertFalse(Exit.isSuccess(leaked.exit));
});

const shallowCloneOf = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, CommandServices | Scope.Scope> =>
  Effect.gen(function* shallowClone() {
    const origin = yield* repositoryWith({ files });
    yield* runGit(origin, ["add", "-A"]);
    yield* commitEmpty(origin, "feat: add the files");
    const fs = yield* FileSystem.FileSystem;
    const parent = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-clone-" }).pipe(Effect.orDie);
    yield* runGit(parent, ["clone", "-q", "--depth", "1", `file://${origin}`, "clone"]);
    return `${parent}/clone`;
  });

const scansTheTreeOfAShallowClone = Effect.gen(function* scansTheTreeOfAShallowClone() {
  const clean = yield* shallowCloneOf({ "clean.txt": "hello\n" });
  const leaked = yield* shallowCloneOf({ "leak.txt": `${LEAK}\n` });
  const cleanRun = yield* run(clean, []);
  const leakedRun = yield* run(leaked, []);
  deepStrictEqual(failedChecksOf(cleanRun.output), []);
  deepStrictEqual(failedChecksOf(leakedRun.output), ["✗ h56m"]);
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

  it.effect("scans the staged changes for the pre-commit hook", () => scansTheStagedChanges);

  it.effect(
    "refuses to push a ref other than HEAD for the pre-push hook",
    () => refusesRefsOtherThanHead,
  );

  it.effect(
    "skips the merge when the push only deletes branches or sends tags",
    () => skipsTheMergeWithoutABranchUpdate,
  );

  it.effect(
    "scans the committed tree when the clone has no history to diff",
    () => scansTheTreeOfAShallowClone,
  );
});

layer(fixtureLayer)("vpa --check and --skip", (it) => {
  it.effect("runs only the named check or every check but it", () => runsTheChosenChecks);
});
