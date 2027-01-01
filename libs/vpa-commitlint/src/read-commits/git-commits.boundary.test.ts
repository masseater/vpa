import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, ConfigProvider, Effect, FileSystem, Path, String as Str } from "effect";
import type { Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { listCommits } from "./git-commits.ts";
import { resolveRange } from "./range.ts";

/** @hime5 vpa-commitlint.test.git-commits.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-commitlint.test.git-commits.object-directory */
const OBJECT_DIRECTORY = 2;

/** @hime5 vpa-commitlint.test.git-commits.no-commit */
const NO_COMMIT = "0000000000000000000000000000000000000000";

/** @hime5 vpa-commitlint.test.git-commits.directory */
const directory = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "vpa-commitlint-" })),
  Effect.orDie,
);

const git = (cwd: string, ...args: readonly string[]): Effect.Effect<string, never, Services> =>
  run("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
    cwd,
  }).pipe(Effect.orDie);

const commit = (cwd: string, message: string): Effect.Effect<string, never, Services> =>
  git(cwd, "commit", "-q", "--allow-empty", "-m", message);

const messagesIn = (
  root: string,
  variables: Readonly<Record<string, string>>,
): Effect.Effect<readonly string[], string, Services> =>
  resolveRange(root).pipe(
    Effect.flatMap((range) => listCommits(root, range)),
    Effect.mapBoth({
      onFailure: ({ message }) => message,
      onSuccess: Arr.map(({ message }) => message),
    }),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(variables)),
  );

/** @hime5 vpa-commitlint.test.git-commits.repository */
const repository = Effect.gen(function* setUp() {
  const root = yield* directory;
  yield* git(root, "init", "-q", "-b", "main");
  yield* commit(root, "feat: one");
  yield* git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  yield* git(root, "checkout", "-q", "-b", "side");
  yield* commit(root, "feat: side");
  yield* git(root, "checkout", "-q", "main");
  yield* commit(root, "feat: two\n\n# a line that git keeps");
  yield* git(root, "merge", "-q", "--no-ff", "-m", "feat: merge", "side");
  return root;
});

/** @hime5 vpa-commitlint.test.git-commits.lists-new-commits */
const listsNewCommits = Effect.gen(function* lists() {
  const root = yield* repository;
  yield* git(root, "branch", "origin/main");
  const messages = yield* messagesIn(root, {});
  const unset = yield* messagesIn(root, { VPA_BASE: "" });
  deepStrictEqual(
    new Set(messages),
    new Set(["feat: merge\n", "feat: side\n", "feat: two\n\n# a line that git keeps\n"]),
  );
  deepStrictEqual(unset, messages);
});

/** @hime5 vpa-commitlint.test.git-commits.starts-at-the-given-base */
const startsAtTheGivenBase = Effect.gen(function* given() {
  const root = yield* repository;
  const messages = yield* messagesIn(root, { VPA_BASE: "HEAD^" });
  deepStrictEqual(new Set(messages), new Set(["feat: merge\n", "feat: side\n"]));
});

/** @hime5 vpa-commitlint.test.git-commits.lists-the-whole-history */
const listsTheWholeHistory = Effect.gen(function* whole() {
  const root = yield* repository;
  const first = yield* messagesIn(root, { VPA_BASE: NO_COMMIT });
  yield* git(root, "update-ref", "-d", "refs/remotes/origin/main");
  const alone = yield* messagesIn(root, {});
  const expected = ["feat: merge\n", "feat: one\n", "feat: side\n"];
  deepStrictEqual([Arr.difference(expected, first), Arr.difference(expected, alone)], [[], []]);
});

/** @hime5 vpa-commitlint.test.git-commits.refuses-an-unknown-base */
const refusesAnUnknownBase = Effect.gen(function* unknown() {
  const root = yield* repository;
  const message = yield* Effect.flip(messagesIn(root, { VPA_BASE: "origin/release" }));
  assertInclude(message, "VPA_BASE の origin/release がこのクローンに無い");
});

/** @hime5 vpa-commitlint.test.git-commits.clone-of-one-commit */
const cloneOfOneCommit = Effect.gen(function* setUp() {
  const path = yield* Path.Path;
  const top = yield* directory;
  const upstream = path.join(top, "upstream");
  const clone = path.join(top, "clone");
  yield* git(top, "init", "-q", "-b", "main", upstream);
  yield* Effect.forEach(
    ["feat: one", "no type", "feat: two"],
    (message) => commit(upstream, message),
    { concurrency: 1 },
  );
  yield* git(upstream, "branch", "release", "HEAD~2");
  yield* git(top, "clone", "-q", "--depth=1", `file://${upstream}`, clone);
  return clone;
});

/** @hime5 vpa-commitlint.test.git-commits.refuses-a-cut-history */
const refusesACutHistory = Effect.gen(function* cut() {
  const clone = yield* cloneOfOneCommit;
  const refspec = "refs/heads/release:refs/remotes/origin/release";
  yield* git(clone, "fetch", "-q", "--depth=1", "origin", refspec);
  const refused = yield* Effect.flip(messagesIn(clone, { VPA_BASE: "origin/release" }));
  yield* git(clone, "fetch", "-q", "--unshallow", "origin");
  const messages = yield* messagesIn(clone, { VPA_BASE: "origin/release" });
  assertInclude(refused, "git fetch --unshallow origin");
  deepStrictEqual(messages, ["feat: two\n", "no type\n"]);
});

/** @hime5 vpa-commitlint.test.git-commits.lists-new-commits-of-a-shallow-clone */
const listsNewCommitsOfAShallowClone = Effect.gen(function* shallow() {
  const clone = yield* cloneOfOneCommit;
  yield* commit(clone, "feat: mine");
  const messages = yield* messagesIn(clone, {});
  deepStrictEqual(messages, ["feat: mine\n"]);
});

/** @hime5 vpa-commitlint.test.git-commits.lists-nothing-before-the-first-commit */
const listsNothingBeforeTheFirstCommit = Effect.gen(function* unborn() {
  const root = yield* directory;
  yield* git(root, "init", "-q");
  const messages = yield* messagesIn(root, {});
  deepStrictEqual(messages, []);
});

/** @hime5 vpa-commitlint.test.git-commits.fails-without-a-repository */
const failsWithoutARepository = Effect.gen(function* outside() {
  const root = yield* directory;
  const message = yield* Effect.flip(messagesIn(root, {}));
  assertInclude(message, "not a git repository");
});

/** @hime5 vpa-commitlint.test.git-commits.fails-in-a-damaged-repository */
const failsInADamagedRepository = Effect.gen(function* damaged() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repository;
  const oid = yield* git(root, "rev-parse", "HEAD^");
  const [start, rest] = [Str.takeLeft(OBJECT_DIRECTORY)(oid), Str.slice(OBJECT_DIRECTORY)(oid)];
  yield* fs.remove(path.join(root, ".git", "objects", start, rest)).pipe(Effect.orDie);
  const message = yield* Effect.flip(messagesIn(root, {}));
  assertInclude(message, oid);
});

layer(fixtureLayer)("listing the commits to lint", (it) => {
  it.effect(
    "lists what the default branch lacks, commits of merged branches included",
    () => listsNewCommits,
  );

  it.effect("starts at VPA_BASE", () => startsAtTheGivenBase);

  it.effect("lists every commit when nothing was there before", () => listsTheWholeHistory);

  it.effect("fails when the clone lacks VPA_BASE", () => refusesAnUnknownBase);

  it.effect("fails when the clone lacks commits of the range", () => refusesACutHistory);

  it.effect("lists the new commits of a shallow clone", () => listsNewCommitsOfAShallowClone);

  it.effect("lists nothing before the first commit", () => listsNothingBeforeTheFirstCommit);

  it.effect("fails where git finds no repository", () => failsWithoutARepository);

  it.effect("fails when git cannot read a commit", () => failsInADamagedRepository);
});
