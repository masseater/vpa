import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, FileSystem, Layer, Path, Stdio } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandServices } from "#/command.ts";

import { mergeRemote } from "./merge-remote.ts";

/** @hime5 vpa-git-hooks.test.merge-remote.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | CommandServices
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-git-hooks.test.merge-remote.clones-type */
interface Clones {
  readonly top: string;
  readonly upstream: string;
  readonly local: string;
}

/** @hime5 vpa-git-hooks.test.merge-remote.identity */
const IDENTITY = ["-c", "user.name=test", "-c", "user.email=test@example.com"];

/** @hime5 vpa-git-hooks.test.merge-remote.fails-the-second-time */
const FAILS_THE_SECOND_TIME = `#!/bin/sh
echo call >> "$0.calls"
[ "$(grep -c call "$0.calls")" -ne 2 ] || exit 1
exec git upload-pack "$@"
`;

/** @hime5 vpa-git-hooks.test.merge-remote.executable */
const EXECUTABLE = 0o755;

/** @hime5 vpa-git-hooks.test.merge-remote.layer */
const FIXTURE = Layer.mergeAll(fixtureLayer, Stdio.layerTest({}));

const git = (cwd: string, ...args: readonly string[]): Effect.Effect<string, never, Services> =>
  run("git", args, { cwd }).pipe(Effect.orDie);

const write = (cwd: string, file: string, text: string): Effect.Effect<void, never, Services> =>
  Effect.gen(function* writeOne() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.writeFileString(path.join(cwd, file), text);
  }).pipe(Effect.orDie);

const read = (cwd: string, file: string): Effect.Effect<string, never, Services> =>
  Effect.gen(function* readOne() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.readFileString(path.join(cwd, file));
  }).pipe(Effect.orDie);

const commit = (cwd: string, file: string, text: string): Effect.Effect<void, never, Services> =>
  write(cwd, file, text).pipe(
    Effect.andThen(git(cwd, "add", file)),
    Effect.andThen(git(cwd, "commit", "-q", "-m", file)),
  );

const pushTo = (cwd: string, branch: string): Effect.Effect<string, never, Services> =>
  git(cwd, "push", "-q", "origin", `HEAD:refs/heads/${branch}`);

const filesOf = (cwd: string): Effect.Effect<string, never, Services> =>
  git(cwd, "ls-tree", "--name-only", "HEAD");

const refusal = (
  cwd: string,
  ...pushed: readonly string[]
): Effect.Effect<string, void, Services> =>
  mergeRemote(cwd, pushed).pipe(
    Effect.flip,
    Effect.map(({ message }) => message),
  );

const cloneIn = (top: string, name: string): Effect.Effect<string, never, Services> =>
  Path.Path.pipe(
    Effect.map((path) => path.join(top, name)),
    Effect.tap(git(top, "clone", "-q", ...IDENTITY, "remote.git", name)),
  );

/** @hime5 vpa-git-hooks.test.merge-remote.clones */
const clones: Effect.Effect<Clones, never, Services> = Effect.gen(function* setUp() {
  const fs = yield* FileSystem.FileSystem;
  const top = yield* fs.makeTempDirectoryScoped({ prefix: "merge-remote-" }).pipe(Effect.orDie);
  yield* git(top, "init", "-q", "--bare", "-b", "main", "remote.git");
  const upstream = yield* cloneIn(top, "upstream");
  yield* commit(upstream, "a", "a\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  const local = yield* cloneIn(top, "local");
  yield* git(local, "checkout", "-q", "-b", "work");
  return { top, upstream, local };
});

const pushOnTopOf = (cwd: string, branch: string): Effect.Effect<void, never, Services> =>
  git(cwd, "fetch", "-q", "origin", branch).pipe(
    Effect.andThen(git(cwd, "checkout", "-q", "--detach", "FETCH_HEAD")),
    Effect.andThen(commit(cwd, "others", "others\n")),
    Effect.andThen(pushTo(cwd, branch)),
  );

/** @hime5 vpa-git-hooks.test.merge-remote.passes-when-current */
const passesWhenCurrent = Effect.gen(function* current() {
  const { local } = yield* clones;
  yield* commit(local, "b", "b\n");
  yield* mergeRemote(local, ["work"]);
  const files = yield* filesOf(local);
  strictEqual(files, "a\nb");
});

/** @hime5 vpa-git-hooks.test.merge-remote.merges-new-commits */
const mergesNewCommits = Effect.gen(function* merges() {
  const { upstream, local } = yield* clones;
  yield* commit(local, "b", "b\n").pipe(Effect.andThen(pushTo(local, "work")));
  yield* pushOnTopOf(upstream, "work");
  yield* git(upstream, "checkout", "-q", "main");
  yield* commit(upstream, "c", "c\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  const message = yield* refusal(local, "work");
  const files = yield* filesOf(local);
  yield* mergeRemote(local, ["work"]);
  assertInclude(message, "Merged origin/main and origin/work into this branch. Push again");
  strictEqual(files, "a\nb\nc\nothers");
});

/** @hime5 vpa-git-hooks.test.merge-remote.takes-the-pushed-name */
const takesThePushedName = Effect.gen(function* named() {
  const { upstream, local } = yield* clones;
  yield* commit(local, "b", "b\n").pipe(Effect.andThen(pushTo(local, "feature")));
  yield* pushOnTopOf(upstream, "feature");
  yield* git(upstream, "checkout", "-q", "main");
  yield* commit(upstream, "unrelated", "").pipe(Effect.andThen(pushTo(upstream, "work")));
  const message = yield* refusal(local, "feature");
  const files = yield* filesOf(local);
  assertInclude(message, "Merged origin/feature into this branch.");
  strictEqual(files, "a\nb\nothers");
});

/** @hime5 vpa-git-hooks.test.merge-remote.merges-into-a-detached-head */
const mergesIntoADetachedHead = Effect.gen(function* detached() {
  const { upstream, local } = yield* clones;
  yield* git(local, "checkout", "-q", "--detach");
  yield* commit(upstream, "c", "c\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  yield* refusal(local, "work");
  const files = yield* filesOf(local);
  strictEqual(files, "a\nc");
});

/** @hime5 vpa-git-hooks.test.merge-remote.is-not-fooled-by-a-local-name */
const isNotFooledByALocalName = Effect.gen(function* ambiguous() {
  const { upstream, local } = yield* clones;
  yield* git(local, "branch", "origin/main");
  yield* commit(upstream, "c", "c\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  yield* refusal(local, "work");
  const files = yield* filesOf(local);
  strictEqual(files, "a\nc");
});

/** @hime5 vpa-git-hooks.test.merge-remote.passes-with-main-only-refspec */
const passesWithMainOnlyRefspec = Effect.gen(function* narrow() {
  const { local } = yield* clones;
  yield* git(local, "config", "remote.origin.fetch", "+refs/heads/main:refs/remotes/origin/main");
  yield* commit(local, "b", "b\n").pipe(Effect.andThen(pushTo(local, "work")));
  yield* commit(local, "c", "c\n");
  yield* mergeRemote(local, ["work"]);
  const tracked = yield* git(local, "log", "-1", "--format=%s", "refs/remotes/origin/work");
  strictEqual(tracked, "b");
});

/** @hime5 vpa-git-hooks.test.merge-remote.skips-own-rewritten-commits */
const skipsOwnRewrittenCommits = Effect.gen(function* rewritten() {
  const { local } = yield* clones;
  yield* commit(local, "b", "b\n").pipe(Effect.andThen(pushTo(local, "work")));
  yield* git(local, "reset", "-q", "--hard", "HEAD~1");
  yield* commit(local, "c", "c\n");
  yield* mergeRemote(local, ["work"]);
  const files = yield* filesOf(local);
  strictEqual(files, "a\nc");
});

/** @hime5 vpa-git-hooks.test.merge-remote.aborts-on-conflict */
const abortsOnConflict = Effect.gen(function* conflicts() {
  const { upstream, local } = yield* clones;
  yield* commit(local, "a", "local\n");
  yield* commit(upstream, "a", "upstream\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  const message = yield* refusal(local, "work");
  const status = yield* git(local, "status", "--porcelain");
  assertInclude(message, "CONFLICT (content): Merge conflict in a");
  strictEqual(status, "");
});

const startMerge = (cwd: string): Effect.Effect<void, never, Services> =>
  git(cwd, "checkout", "-q", "-b", "side").pipe(
    Effect.andThen(commit(cwd, "side", "side\n")),
    Effect.andThen(git(cwd, "checkout", "-q", "work")),
    Effect.andThen(git(cwd, "merge", "-q", "--no-commit", "--no-ff", "side")),
    Effect.andThen(write(cwd, "side", "resolved by hand\n")),
  );

/** @hime5 vpa-git-hooks.test.merge-remote.leaves-an-unfinished-merge */
const leavesAnUnfinishedMerge = Effect.gen(function* unfinished() {
  const { upstream, local } = yield* clones;
  yield* startMerge(local);
  yield* commit(upstream, "c", "c\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  const message = yield* refusal(local, "work");
  const text = yield* read(local, "side");
  assertInclude(message, "a merge is in progress");
  strictEqual(text, "resolved by hand\n");
});

/** @hime5 vpa-git-hooks.test.merge-remote.keeps-uncommitted-files */
const keepsUncommittedFiles = Effect.gen(function* uncommitted() {
  const { upstream, local } = yield* clones;
  yield* commit(upstream, "a", "upstream\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  yield* write(local, "a", "not committed\n");
  const message = yield* refusal(local, "work");
  const text = yield* read(local, "a");
  assertInclude(message, "would be overwritten by merge");
  strictEqual(text, "not committed\n");
});

/** @hime5 vpa-git-hooks.test.merge-remote.fails-when-unreadable */
const failsWhenUnreadable = Effect.gen(function* unreadable() {
  const { local } = yield* clones;
  yield* git(local, "remote", "set-url", "origin", "../missing.git");
  const message = yield* refusal(local, "work");
  assertInclude(message, "'../missing.git' does not appear to be a git repository");
});

/** @hime5 vpa-git-hooks.test.merge-remote.passes-without-a-remote */
const passesWithoutARemote = Effect.gen(function* alone() {
  const { local } = yield* clones;
  yield* git(local, "remote", "rename", "origin", "elsewhere");
  yield* mergeRemote(local, ["work"]);
});

/** @hime5 vpa-git-hooks.test.merge-remote.fetches-again */
const fetchesAgain = Effect.gen(function* again() {
  const fs = yield* FileSystem.FileSystem;
  const { top, upstream, local } = yield* clones;
  yield* commit(upstream, "c", "c\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  yield* write(top, "upload-pack", FAILS_THE_SECOND_TIME);
  yield* fs.chmod(`${top}/upload-pack`, EXECUTABLE).pipe(Effect.orDie);
  yield* git(local, "config", "remote.origin.uploadpack", `${top}/upload-pack`);
  const message = yield* refusal(local, "work");
  const calls = yield* read(top, "upload-pack.calls");
  assertInclude(message, "Merged origin/main into this branch.");
  strictEqual(calls, "call\ncall\ncall\n");
});

const shallowClone = (top: string, depth: string): Effect.Effect<string, never, Services> =>
  git(
    top,
    "clone",
    "-q",
    `--depth=${depth}`,
    "--branch=work",
    ...IDENTITY,
    `file://${top}/remote.git`,
    "shallow",
  ).pipe(Effect.as(`${top}/shallow`));

/** @hime5 vpa-git-hooks.test.merge-remote.passes-from-a-shallow-clone */
const passesFromAShallowClone = Effect.gen(function* cut() {
  const { top, local } = yield* clones;
  yield* commit(local, "b", "b\n").pipe(Effect.andThen(pushTo(local, "work")));
  const shallow = yield* shallowClone(top, "1");
  yield* commit(shallow, "c", "c\n");
  yield* mergeRemote(shallow, ["work"]);
  const files = yield* filesOf(shallow);
  strictEqual(files, "a\nb\nc");
});

const dropAndMergeAnOldBranch = ({
  upstream,
  local,
}: Clones): Effect.Effect<string, never, Services> =>
  git(local, "branch", "old").pipe(
    Effect.andThen(commit(upstream, "dropped", "")),
    Effect.andThen(pushTo(upstream, "main")),
    Effect.andThen(git(local, "pull", "-q", "--ff-only", "origin", "main")),
    Effect.andThen(git(local, "rm", "-q", "dropped")),
    Effect.andThen(commit(local, "b", "b\n")),
    Effect.andThen(commit(local, "c", "c\n")),
    Effect.andThen(git(local, "checkout", "-q", "old")),
    Effect.andThen(commit(local, "old", "old\n")),
    Effect.andThen(git(local, "checkout", "-q", "work")),
    Effect.andThen(git(local, "merge", "-q", "--no-edit", "old")),
    Effect.andThen(pushTo(local, "work")),
  );

/** @hime5 vpa-git-hooks.test.merge-remote.keeps-a-file-dropped */
const keepsAFileDropped = Effect.gen(function* dropped() {
  const made = yield* clones;
  yield* dropAndMergeAnOldBranch(made);
  const shallow = yield* shallowClone(made.top, "3");
  yield* commit(made.upstream, "d", "d\n").pipe(Effect.andThen(pushTo(made.upstream, "main")));
  const message = yield* refusal(shallow, "work");
  const files = yield* filesOf(shallow);
  assertInclude(message, "Merged origin/main into this branch.");
  strictEqual(files, "a\nb\nc\nd\nold");
});

const linkedWorktree = ({ top, local }: Clones): Effect.Effect<string, never, Services> =>
  Effect.gen(function* linked() {
    const fs = yield* FileSystem.FileSystem;
    const worktree = `${top}/linked`;
    yield* git(local, "worktree", "add", "-q", "-b", "linked", worktree);
    yield* fs.makeDirectory(`${worktree}/app`).pipe(Effect.orDie);
    return worktree;
  });

const refusalInHook = (gitDirectory: string, root: string): Effect.Effect<string, void, Services> =>
  Effect.gen(function* hook() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const inHook = ChildProcessSpawner.make((command) =>
      spawner.spawn(ChildProcess.setEnv(command, { GIT_DIR: gitDirectory })),
    );
    return yield* refusal(root, "linked").pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, inHook),
    );
  });

/** @hime5 vpa-git-hooks.test.merge-remote.merges-at-the-top */
const mergesAtTheTop = Effect.gen(function* above() {
  const made = yield* clones;
  const worktree = yield* linkedWorktree(made);
  yield* commit(made.upstream, "c", "c\n").pipe(Effect.andThen(pushTo(made.upstream, "main")));
  const gitDirectory = yield* git(worktree, "rev-parse", "--absolute-git-dir");
  yield* refusalInHook(gitDirectory, `${worktree}/app`);
  const status = yield* git(worktree, "status", "--porcelain");
  const files = yield* filesOf(worktree);
  deepStrictEqual([status, files], ["", "a\nc"]);
});

/** @hime5 vpa-git-hooks.test.merge-remote.merges-at-the-root */
const mergesAtTheRoot = Effect.gen(function* apart() {
  const fs = yield* FileSystem.FileSystem;
  const { top, upstream, local } = yield* clones;
  yield* commit(upstream, "c", "c\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  yield* fs.rename(`${local}/.git`, `${top}/apart`).pipe(Effect.orDie);
  yield* refusalInHook(`${top}/apart`, local);
  const text = yield* read(local, "c");
  strictEqual(text, "c\n");
});

/** @hime5 vpa-git-hooks.test.merge-remote.merges-in-two-worktrees */
const mergesInTwoWorktrees = Effect.gen(function* atOnce() {
  const { top, upstream, local } = yield* clones;
  yield* git(local, "worktree", "add", "-q", "-b", "other", `${top}/other`);
  yield* commit(upstream, "c", "c\n").pipe(Effect.andThen(pushTo(upstream, "main")));
  const messages = yield* Effect.all([refusal(local, "work"), refusal(`${top}/other`, "other")], {
    concurrency: "unbounded",
  });
  deepStrictEqual(
    messages,
    Arr.replicate(
      "Merged origin/main into this branch. Push again so the merged tree is checked and pushed.",
      messages.length,
    ),
  );
});

layer(FIXTURE)("merging the remote before a push", (it) => {
  it.effect("passes when the branch already has the remote commits", () => passesWhenCurrent);

  it.effect("merges new commits of both branches and passes the next push", () => mergesNewCommits);

  it.effect(
    "looks at the branch that is pushed, not at one with the local name",
    () => takesThePushedName,
  );

  it.effect("merges into a detached HEAD", () => mergesIntoADetachedHead);

  it.effect(
    "finds the default branch beside a local branch named origin/main",
    () => isNotFooledByALocalName,
  );

  it.effect(
    "fetches the branch when the clone only tracks the default branch",
    () => passesWithMainOnlyRefspec,
  );

  it.effect(
    "leaves out the commits of the branch that it rewrote itself",
    () => skipsOwnRewrittenCommits,
  );

  it.effect("passes when there is no remote named origin", () => passesWithoutARemote);

  it.effect("fetches again when the first try fails", () => fetchesAgain);
});

layer(FIXTURE)("merging the remote in a linked worktree", (it) => {
  it.effect("merges in two worktrees that push at the same time", () => mergesInTwoWorktrees);

  it.effect("merges at the top when vite.config.ts lies below it", () => mergesAtTheTop);

  it.effect("merges at the root when the repository lies elsewhere", () => mergesAtTheRoot);
});

layer(FIXTURE)("merging the remote in a shallow clone", (it) => {
  it.effect("passes when the branch has the commits beyond the cut", () => passesFromAShallowClone);

  it.effect("does not bring back a file that the branch dropped", () => keepsAFileDropped);
});

layer(FIXTURE)("stopping a push that cannot be merged", (it) => {
  it.effect("aborts the merge when it conflicts and names the files", () => abortsOnConflict);

  it.effect("leaves a merge alone that is not finished", () => leavesAnUnfinishedMerge);

  it.effect(
    "keeps files that are not committed and says why it stopped",
    () => keepsUncommittedFiles,
  );

  it.effect("fails when the remote cannot be read", () => failsWhenUnreadable);
});
