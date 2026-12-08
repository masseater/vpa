import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Effect, Exit, FileSystem, Array as Arr, String as Str, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandServices } from "#/command.ts";
import { NO_FOO_RULE, commitEmpty, lines, runGit } from "#/fixture.test.support.ts";

import {
  failedChecksOf,
  manifest,
  repositoryWith,
  run,
  runPiped,
  statusLines,
} from "./vpa.test.support.ts";

/**
 * Fake AWS access key, split in the source so the scanner of this repository does not flag it, that
 * the secret scan must catch.
 * @hime5 vite-plus-adopt.test.vpa.leak
 */
const LEAK = Arr.join(["AKIA", "Z7XQ2JN4VBD3KPLM"], "");

/**
 * Checks that a clean repository passes every configured check and lists each as passed.
 * @hime5 vite-plus-adopt.test.vpa.passes-every-configured-check
 */
const passesEveryConfiguredCheck = Effect.gen(function* passesEveryConfiguredCheck() {
  const root = yield* repositoryWith({ commits: ["feat: second"] });
  const { exit, output } = yield* run(root, []);
  assertTrue(Exit.isSuccess(exit));
  deepStrictEqual(statusLines(output), ["✓ h56m", "✓ commitlint", "✓ dependencies", "✓ textlint"]);
});

/**
 * Checks that failing checks are named and their findings listed by rule and file.
 * @hime5 vite-plus-adopt.test.vpa.names-the-failing-checks
 */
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

/**
 * Checks that tool config kept outside vite.config.ts is reported, except for files in nested
 * directories.
 * @hime5 vite-plus-adopt.test.vpa.reports-config-files-left-outside
 */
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

/**
 * Root config whose textlint applies a rule only to text files under notes.
 * @hime5 vite-plus-adopt.test.vpa.source-config
 */
const SOURCE_CONFIG = lines(
  'export default { textlint: { rules: {}, sources: [{ files: ["notes/**/*.txt"],',
  '  rules: { "no-foo": true } }] } };',
);

/**
 * Checks that textlint runs on the files a source entry names and not on other documents.
 * @hime5 vite-plus-adopt.test.vpa.lints-the-configured-sources
 */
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

/**
 * Checks that the commit-msg mode accepts a good message file and rejects a bad one, a missing path
 * and an unknown flag.
 * @hime5 vite-plus-adopt.test.vpa.lints-the-commit-message-file
 */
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

/**
 * Checks that a message passed on the command line is linted and that a missing message fails.
 * @hime5 vite-plus-adopt.test.vpa.lints-a-given-message
 */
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

/**
 * Hex length of a full Git object id.
 * @hime5 vite-plus-adopt.test.vpa.sha-length
 */
const SHA_LENGTH = 40;

/**
 * All-zero object id that Git's pre-push input uses for a missing ref.
 * @hime5 vite-plus-adopt.test.vpa.zero-sha
 */
const ZERO = pipe("0", Str.repeat(SHA_LENGTH));

/**
 * Checks that the pre-push mode fails when pushing a ref other than HEAD but allows deletions, tags
 * and empty input.
 * @hime5 vite-plus-adopt.test.vpa.refuses-refs-other-than-head
 */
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

/** Adds an origin that holds a commit the repository lacks. */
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

/**
 * Checks that a push which only deletes a branch passes without merging the ahead remote.
 * @hime5 vite-plus-adopt.test.vpa.skips-the-merge-without-a-branch-update
 */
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

/**
 * Checks that the staged mode passes on clean staged files and fails once a leaked key is staged.
 * @hime5 vite-plus-adopt.test.vpa.scans-the-staged-changes
 */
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

/** Commits the given files to a new repository and returns a depth-one clone of it. */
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

/**
 * Checks that a shallow clone's tree is scanned for secrets, passing when clean and failing on a
 * leaked key.
 * @hime5 vite-plus-adopt.test.vpa.scans-the-tree-of-a-shallow-clone
 */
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
