import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Path,
  Sink,
  Stdio,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { prePush } from "./pre-push.ts";

/** @hime5 vpa-git-hooks.test.pre-push.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-git-hooks.test.pre-push.executable */
const EXECUTABLE = 0o755;

const git = (cwd: string, ...args: readonly string[]): Effect.Effect<string, never, Services> =>
  run("git", args, { cwd }).pipe(Effect.orDie);

const commit = (cwd: string, subject: string): Effect.Effect<string, never, Services> =>
  git(cwd, "commit", "-q", "--allow-empty", "-m", subject);

const recordPushes = (cwd: string): Effect.Effect<void, never, Services> =>
  Effect.gen(function* record() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const hook = path.join(cwd, ".git", "hooks", "pre-push");
    yield* fs.makeDirectory(path.dirname(hook), { recursive: true });
    yield* fs.writeFileString(hook, "#!/bin/sh\ncat > pushed\nexit 1\n");
    yield* fs.chmod(hook, EXECUTABLE);
  }).pipe(Effect.orDie);

const clonesIn = (top: string): Effect.Effect<string, never, Services> =>
  Effect.gen(function* clones() {
    const path = yield* Path.Path;
    const local = path.join(top, "local");
    yield* git(top, "init", "-q", "--bare", "-b", "main", "remote.git");
    yield* git(top, "init", "-q", "-b", "main", local);
    yield* git(local, "remote", "add", "origin", "../remote.git");
    yield* git(local, "config", "user.name", "test");
    yield* git(local, "config", "user.email", "test@example.com");
    return local;
  });

/** @hime5 vpa-git-hooks.test.pre-push.repository */
const repository = Effect.gen(function* setUp() {
  const fs = yield* FileSystem.FileSystem;
  const top = yield* fs.makeTempDirectoryScoped({ prefix: "pre-push-" }).pipe(Effect.orDie);
  const local = yield* clonesIn(top);
  yield* commit(local, "one");
  yield* git(local, "tag", "v1");
  yield* git(local, "notes", "add", "-m", "a note");
  yield* git(local, "push", "-q", "origin", "main", "main:gone");
  yield* commit(local, "two");
  yield* recordPushes(local);
  return local;
});

const linesOfPush = (
  cwd: string,
  ...refspecs: readonly string[]
): Effect.Effect<string, never, Services> =>
  Effect.gen(function* push() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* run("git", ["push", "origin", ...refspecs], { cwd }).pipe(Effect.flip);
    return yield* fs.readFileString(path.join(cwd, "pushed"));
  }).pipe(Effect.orDie);

const given = (lines: string): Stdio.Stdio => {
  const input = new TextEncoder().encode(lines);
  return Stdio.make({
    args: Effect.succeed([]),
    stdin: Stream.make(input),
    stdout: () => Sink.drain,
    stderr: () => Sink.drain,
  });
};

const checked = (cwd: string, lines: string): Effect.Effect<string, never, Services> =>
  prePush(cwd).pipe(
    Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "passed" }),
    Effect.provideService(Stdio.Stdio, given(lines)),
  );

/** @hime5 vpa-git-hooks.test.pre-push.names-other-commits */
const namesOtherCommits = Effect.gen(function* others() {
  const local = yield* repository;
  const lines = yield* linesOfPush(
    local,
    "HEAD:refs/heads/new",
    "HEAD~1:refs/heads/older",
    "HEAD@{1 day ago}:refs/heads/dated",
    ":gone",
    "v1",
  );
  const message = yield* checked(local, lines);
  strictEqual(
    message,
    Arr.join(
      [
        "pre-push checks only the tree that is checked out, and these refs point at other commits:",
        "  HEAD~1 -> refs/heads/older",
        "  HEAD@{1 day ago} -> refs/heads/dated",
        "Check out each branch or tag and push it on its own, so its own tree is checked.",
      ],
      "\n",
    ),
  );
});

/** @hime5 vpa-git-hooks.test.pre-push.tagging */
const TAGGING = [
  ["tag", "-a", "-m", "on main", "at-head"],
  ["tag", "-a", "-m", "on the remote", "released", "HEAD~1"],
  ["checkout", "-q", "-b", "aside", "HEAD~1"],
  ["commit", "-q", "--allow-empty", "-m", "aside"],
  ["tag", "aside-light"],
  ["tag", "-a", "-m", "aside", "aside-annotated"],
  ["tag", "tree", "HEAD^{tree}"],
  ["update-ref", "refs/remotes/upstream/aside", "aside"],
  ["checkout", "-q", "main"],
];

/** @hime5 vpa-git-hooks.test.pre-push.seen */
const SEEN = ["at-head", "released", "v1"];

/** @hime5 vpa-git-hooks.test.pre-push.unseen */
const UNSEEN = [
  "refs/tags/aside-light",
  "refs/tags/aside-annotated",
  "refs/tags/tree",
  "refs/notes/commits",
];

const isIndented = Str.startsWith("  ");

/** @hime5 vpa-git-hooks.test.pre-push.names-unseen-tags */
const namesUnseenTags = Effect.gen(function* unseen() {
  const local = yield* repository;
  yield* Effect.forEach(TAGGING, (args) => git(local, ...args), { concurrency: 1 });
  const lines = yield* linesOfPush(local, ...SEEN, ...UNSEEN);
  const message = yield* checked(local, lines);
  deepStrictEqual(
    pipe(Str.split(message, "\n"), Arr.filter(isIndented)),
    pipe(
      UNSEEN,
      Arr.map((ref) => `  ${ref} -> ${ref}`),
    ),
  );
});

/** @hime5 vpa-git-hooks.test.pre-push.passes-without-branches */
const passesWithoutBranches = Effect.gen(function* noBranch() {
  const local = yield* repository;
  yield* git(local, "tag", "v2");
  const lines = yield* linesOfPush(local, ":gone", "v1", "v2");
  yield* git(local, "remote", "set-url", "origin", "../missing.git");
  const outcomes = yield* Effect.forEach([lines, "", "\n"], (text) => checked(local, text), {
    concurrency: 1,
  });
  deepStrictEqual(outcomes, ["passed", "passed", "passed"]);
});

/** @hime5 vpa-git-hooks.test.pre-push.keeps-commits-of-others */
const keepsCommitsOfOthers = Effect.gen(function* forced() {
  const local = yield* repository;
  yield* git(local, "checkout", "-q", "--detach", "HEAD~1");
  yield* commit(local, "by others");
  yield* git(local, "--git-dir=../remote.git", "fetch", "-q", ".", "HEAD:refs/heads/shared");
  yield* git(local, "checkout", "-q", "main");
  const lines = yield* linesOfPush(local, "+HEAD:refs/heads/shared");
  const message = yield* checked(local, lines);
  const subjects = yield* git(local, "log", "--format=%s", "HEAD^2");
  strictEqual(
    message,
    "Merged origin/shared into this branch. Push again so the merged tree is checked and pushed.",
  );
  strictEqual(subjects, "by others\none");
});

/** @hime5 vpa-git-hooks.test.pre-push.refuses-other-text */
const refusesOtherText = Effect.gen(function* otherText() {
  const local = yield* repository;
  const message = yield* checked(local, "every check has passed\n");
  strictEqual(
    message,
    "pre-push reads the refs that Git writes, and got something else:\nevery check has passed\n",
  );
});

layer(fixtureLayer)("checking the refs of a push", (it) => {
  it.effect("names the branches that point at other commits", () => namesOtherCommits);

  it.effect(
    "names the tags and other refs that bring what no check has seen",
    () => namesUnseenTags,
  );

  it.effect("passes when no branch is updated, without the remote", () => passesWithoutBranches);

  it.effect("merges the commits that a forced push would drop", () => keepsCommitsOfOthers);

  it.effect("refuses a text that Git did not write", () => refusesOtherText);
});
