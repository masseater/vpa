import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { installIn } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { FetchHttpClient } from "effect/http";
import type { HttpClient } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { gitHooks } from "./index.ts";
import { WIRE_GIT_HOOKS_START } from "./skill-tasks.test.fixture.ts";
import type { Files } from "./skill-tasks.test.fixture.ts";

/** @hime5 vpa-git-hooks.test.skill-tasks.solution */
interface Solution {
  readonly viteConfig: string;
  readonly prepare: string;
}

/** @hime5 vpa-git-hooks.test.skill-tasks.grade */
interface Grade {
  readonly prepared: boolean;
  readonly commitMsg: readonly string[];
  readonly prePush: readonly string[];
  readonly untracked: readonly string[];
}

/** @hime5 vpa-git-hooks.test.skill-tasks.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-git-hooks.test.skill-tasks.hooks-directory */
const HOOKS_DIRECTORY = ".vite-hooks";

/** @hime5 vpa-git-hooks.test.skill-tasks.config */
const CONFIG = Arr.join(
  [
    "export default {",
    "  gitHooks: {",
    '    "commit-msg": [\'vpa-commitlint file "$1"\'],',
    '    "pre-push": ["vp run verify"],',
    "  },",
    "};",
    "",
  ],
  "\n",
);

/** @hime5 vpa-git-hooks.test.skill-tasks.correct */
const CORRECT: Solution = { viteConfig: CONFIG, prepare: "vp config && vpa install" };

/** @hime5 vpa-git-hooks.test.skill-tasks.install-first */
const INSTALL_FIRST: Solution = { viteConfig: CONFIG, prepare: "vpa install && vp config" };

/** @hime5 vpa-git-hooks.test.skill-tasks.layer */
const FIXTURE = Layer.mergeAll(fixtureLayer, FetchHttpClient.layer);

const git = (
  root: string,
  args: readonly string[],
): Effect.Effect<string, never, ChildProcessSpawner.ChildProcessSpawner> =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) => spawner.string(ChildProcess.make("git", args, { cwd: root }))),
    Effect.orDie,
  );

const repositoryOf = Effect.fn(function* repositoryOf(
  files: Files,
): Effect.fn.Return<string, never, Services> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-git-hooks-" }).pipe(Effect.orDie);
  yield* Effect.forEach(
    Rec.toEntries(files),
    ([file, source]) => fs.writeFileString(path.join(root, file), source),
    { concurrency: 1, discard: true },
  ).pipe(Effect.orDie);
  yield* git(root, ["init", "-q"]);
  return root;
});

const prepareStep = (
  root: string,
): ((command: string) => Effect.Effect<boolean, never, Services | HttpClient.HttpClient>) =>
  Effect.fn(function* step(
    command: string,
  ): Effect.fn.Return<boolean, never, Services | HttpClient.HttpClient> {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (command === "vp config") {
      yield* fs
        .makeDirectory(path.join(root, HOOKS_DIRECTORY, "_"), { recursive: true })
        .pipe(Effect.orDie);
      return true;
    }
    if (command === "vpa install") {
      return yield* installIn(root).pipe(
        Effect.as(true),
        Effect.tapError(Effect.logDebug),
        Effect.orElseSucceed(() => false),
      );
    }
    return false;
  });

const commandsIn = (file: string): Effect.Effect<readonly string[], never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(file)),
    Effect.tapError(Effect.logDebug),
    Effect.orElseSucceed(() => ""),
    Effect.map(Str.split("\n")),
    Effect.map(Arr.filter((line) => Str.isNonEmpty(line) && !Str.startsWith("#")(line))),
  );

const grade = Effect.fn(function* grade(
  solution: Solution,
): Effect.fn.Return<Grade, never, Services | HttpClient.HttpClient> {
  const path = yield* Path.Path;
  const root = yield* repositoryOf({
    ...WIRE_GIT_HOOKS_START,
    "vite.config.ts": solution.viteConfig,
  });
  const steps = yield* Effect.forEach(Str.split(solution.prepare, " && "), prepareStep(root), {
    concurrency: 1,
  });
  const status = yield* git(root, ["status", "--porcelain", "--untracked-files=all"]);
  return {
    prepared: pipe(steps, Arr.every(Boolean)),
    commitMsg: yield* commandsIn(path.join(root, HOOKS_DIRECTORY, "commit-msg")),
    prePush: yield* commandsIn(path.join(root, HOOKS_DIRECTORY, "pre-push")),
    untracked: pipe(Str.split(status, "\n"), Arr.filter(Str.includes(HOOKS_DIRECTORY))),
  };
});

/** @hime5 vpa-git-hooks.test.skill-tasks.writes-hooks */
const writesHooks = Effect.gen(function* writesHooks() {
  deepStrictEqual(gitHooks().key, "gitHooks");
  const graded = yield* grade(CORRECT);
  assertTrue(graded.prepared);
  deepStrictEqual(graded.commitMsg, ['vpa-commitlint file "$1"']);
  deepStrictEqual(graded.prePush, ["vp run verify"]);
  deepStrictEqual(graded.untracked, []);
});

/** @hime5 vpa-git-hooks.test.skill-tasks.writes-nothing-first */
const writesNothingFirst = Effect.gen(function* writesNothingFirst() {
  const graded = yield* grade(INSTALL_FIRST);
  deepStrictEqual(graded.commitMsg, []);
  deepStrictEqual(graded.prePush, []);
});

layer(FIXTURE)("skill task: wire-git-hooks", (it) => {
  it.effect("writes the hooks when vp config runs first", () => Effect.scoped(writesHooks));

  it.effect("writes no hook when vpa install runs before vp config", () =>
    Effect.scoped(writesNothingFirst),
  );
});
