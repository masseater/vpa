import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, strictEqual } from "@effect/vitest/utils";
import { Effect, Exit, FileSystem, Path, String as Str } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { defaultBranchOf, mergeRemote } from "./merge-remote.ts";

/** Platform services the git fixtures need to spawn git and write files. */
type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path;

/**
 * Paths of the two clones of a test remote: one standing in for other pushers and one for the
 * working copy.
 */
interface Clones {
  readonly upstream: string;
  readonly local: string;
}

/**
 * Git config flags giving every test git command a fixed author, so commits work without a global
 * identity.
 * @hime5 vite-plus-adopt.test.merge-remote.identity
 */
const IDENTITY = ["-c", "user.name=test", "-c", "user.email=test@example.com"];

/** Runs git with the test identity in a directory and returns its output, dying on failure. */
const run = (
  cwd: string,
  args: readonly string[],
): Effect.Effect<string, never, ChildProcessSpawner.ChildProcessSpawner> =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) =>
      spawner.string(ChildProcess.make("git", [...IDENTITY, ...args], { cwd })),
    ),
    Effect.orDie,
  );

/** Writes a file in a clone and commits it with the file name as the subject. */
const commit = (cwd: string, file: string, text: string): Effect.Effect<void, never, Services> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.writeFileString(path.join(cwd, file), text).pipe(Effect.orDie);
    yield* run(cwd, ["add", file]);
    yield* run(cwd, ["commit", "-q", "-m", file]);
  });

/** Pushes the current commit of a clone to main on the remote. */
const pushMain = (
  cwd: string,
): Effect.Effect<string, never, ChildProcessSpawner.ChildProcessSpawner> =>
  run(cwd, ["push", "-q", "origin", "HEAD:main"]);

/** Clones the remote into the working copy, sets its identity and starts a work branch. */
const cloneWorking = (
  top: string,
  remote: string,
  local: string,
): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* working() {
    yield* run(top, ["clone", "-q", remote, local]);
    yield* run(local, ["config", "user.name", "test"]);
    yield* run(local, ["config", "user.email", "test@example.com"]);
    yield* run(local, ["checkout", "-q", "-b", "work"]);
  });

/** Paths of the upstream and local clones inside a temporary directory. */
const clonesUnder = (path: Path.Path, top: string): Clones => ({
  upstream: path.join(top, "upstream"),
  local: path.join(top, "local"),
});

/**
 * Scoped fixture with a bare remote, an upstream clone that pushed one commit to main and a local
 * clone on a work branch.
 * @hime5 vite-plus-adopt.test.merge-remote.clones
 */
const clones: Effect.Effect<Clones, never, Services | Scope.Scope> = Effect.gen(function* setUp() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const top = yield* fs.makeTempDirectoryScoped({ prefix: "merge-remote-" }).pipe(Effect.orDie);
  const remote = path.join(top, "remote.git");
  const { upstream, local } = clonesUnder(path, top);
  yield* run(top, ["init", "-q", "--bare", "-b", "main", remote]);
  yield* run(top, ["clone", "-q", remote, upstream]);
  yield* commit(upstream, "a.txt", "a\n").pipe(Effect.andThen(pushMain(upstream)));
  yield* cloneWorking(top, remote, local);
  return { upstream, local };
});

/**
 * Checks that the merge succeeds when the branch already holds every remote commit.
 * @hime5 vite-plus-adopt.test.merge-remote.passes-when-current
 */
const passesWhenCurrent = Effect.gen(function* current() {
  const { local } = yield* clones;
  yield* commit(local, "b.txt", "b\n");
  const exit = yield* Effect.exit(mergeRemote(local));
  assertTrue(Exit.isSuccess(exit));
});

/**
 * Checks that new commits on the default branch are merged in and the push is stopped so it can be
 * retried.
 * @hime5 vite-plus-adopt.test.merge-remote.merges-new-commits
 */
const mergesNewCommits = Effect.gen(function* merges() {
  const { upstream, local } = yield* clones;
  yield* commit(local, "b.txt", "b\n");
  yield* commit(upstream, "c.txt", "c\n");
  yield* pushMain(upstream);
  const exit = yield* Effect.exit(mergeRemote(local));
  assertTrue(Exit.isFailure(exit));
  const subjects = yield* run(local, ["log", "--format=%s", "-3"]);
  assertTrue(Str.includes("c.txt")(subjects));
});

/**
 * Checks that a conflicting merge fails and leaves the working tree clean.
 * @hime5 vite-plus-adopt.test.merge-remote.aborts-on-conflict
 */
const abortsOnConflict = Effect.gen(function* conflicts() {
  const { upstream, local } = yield* clones;
  yield* commit(local, "a.txt", "local\n");
  yield* commit(upstream, "a.txt", "upstream\n");
  yield* pushMain(upstream);
  const exit = yield* Effect.exit(mergeRemote(local));
  assertTrue(Exit.isFailure(exit));
  const status = yield* run(local, ["status", "--porcelain"]);
  strictEqual(status, "");
});

/**
 * Checks that the branch is still fetched when the clone's refspec tracks only main.
 * @hime5 vite-plus-adopt.test.merge-remote.passes-with-main-only-refspec
 */
const passesWithMainOnlyRefspec = Effect.gen(function* narrow() {
  const { local } = yield* clones;
  yield* run(local, ["config", "remote.origin.fetch", "+refs/heads/main:refs/remotes/origin/main"]);
  yield* commit(local, "b.txt", "b\n");
  yield* run(local, ["push", "-q", "origin", "work"]);
  yield* run(local, ["update-ref", "-d", "refs/remotes/origin/work"]);
  yield* commit(local, "c.txt", "c\n");
  const exit = yield* Effect.exit(mergeRemote(local));
  assertTrue(Exit.isSuccess(exit));
});

/**
 * Checks that commits the branch rewrote away itself are not merged back from the remote.
 * @hime5 vite-plus-adopt.test.merge-remote.skips-own-rewritten-commits
 */
const skipsOwnRewrittenCommits = Effect.gen(function* rewritten() {
  const { local } = yield* clones;
  yield* commit(local, "b.txt", "b\n");
  yield* run(local, ["push", "-q", "origin", "work"]);
  yield* run(local, ["reset", "-q", "--hard", "HEAD~1"]);
  yield* commit(local, "c.txt", "c\n");
  const exit = yield* Effect.exit(mergeRemote(local));
  assertTrue(Exit.isSuccess(exit));
  const subjects = yield* run(local, ["log", "--format=%s"]);
  assertTrue(!Str.includes("b.txt")(subjects));
});

/** Has another clone fetch the work branch, commit on it and push it back. */
const pushOnTopOfWork = (cwd: string): Effect.Effect<void, never, Services> =>
  Effect.gen(function* onTop() {
    yield* run(cwd, ["fetch", "-q", "origin", "work"]);
    yield* run(cwd, ["checkout", "-q", "-b", "work", "FETCH_HEAD"]);
    yield* commit(cwd, "c.txt", "c\n");
    yield* run(cwd, ["push", "-q", "origin", "work"]);
  });

/**
 * Checks that commits someone else pushed to the same branch are merged in before the push.
 * @hime5 vite-plus-adopt.test.merge-remote.merges-commits-others-pushed
 */
const mergesCommitsOthersPushed = Effect.gen(function* others() {
  const { upstream, local } = yield* clones;
  yield* commit(local, "b.txt", "b\n");
  yield* run(local, ["push", "-q", "origin", "work"]);
  yield* pushOnTopOfWork(upstream);
  yield* commit(local, "d.txt", "d\n");
  const exit = yield* Effect.exit(mergeRemote(local));
  assertTrue(Exit.isFailure(exit));
  const subjects = yield* run(local, ["log", "--format=%s"]);
  assertTrue(Str.includes("c.txt")(subjects));
});

layer(fixtureLayer)("merging the remote before a push", (it) => {
  it.effect("passes when the branch already has the remote commits", () =>
    Effect.scoped(passesWhenCurrent),
  );

  it.effect("merges new commits of the default branch and asks for another push", () =>
    Effect.scoped(mergesNewCommits),
  );

  it.effect("fetches the branch when the clone only tracks the default branch", () =>
    Effect.scoped(passesWithMainOnlyRefspec),
  );

  it.effect("leaves out the commits of the branch that it rewrote itself", () =>
    Effect.scoped(skipsOwnRewrittenCommits),
  );

  it.effect("merges commits that others pushed to the branch", () =>
    Effect.scoped(mergesCommitsOthersPushed),
  );

  it.effect("aborts the merge when it conflicts", () => Effect.scoped(abortsOnConflict));

  it.effect("reads the default branch from ls-remote", () =>
    Effect.sync(() => {
      strictEqual(defaultBranchOf("ref: refs/heads/trunk\tHEAD\nabc\tHEAD\n"), "trunk");
      strictEqual(defaultBranchOf(""), "main");
    }),
  );
});
