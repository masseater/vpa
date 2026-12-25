import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Boolean as Bool,
  Config,
  Deferred,
  Effect,
  Equal,
  FileSystem,
  Option,
  Path,
  PlatformError,
  Record as Rec,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { writeGitHooks } from "./git-hooks.ts";
import type { Commands } from "./scripts.ts";

/** @hime5 vpa-git-hooks.test.git-hooks.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-git-hooks.test.git-hooks.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 vpa-git-hooks.test.git-hooks.hooks */
const HOOKS = ".vite-hooks";

/** @hime5 vpa-git-hooks.test.git-hooks.dispatcher */
const DISPATCHER: Files = { ".vite-hooks/_/.gitignore": "*\n" };

/** @hime5 vpa-git-hooks.test.git-hooks.none-changed */
const NONE_CHANGED = 0;

/** @hime5 vpa-git-hooks.test.git-hooks.two-hooks */
const TWO_HOOKS = 2;

/** @hime5 vpa-git-hooks.test.git-hooks.rounds */
const ROUNDS = 3;

/** @hime5 vpa-git-hooks.test.git-hooks.executable */
const EXECUTABLE = 0o755;

/** @hime5 vpa-git-hooks.test.git-hooks.one-kibibyte */
const ONE_KIBIBYTE = 1024;

const hook = (...lines: readonly string[]): string =>
  pipe(
    ["# Written by vpa install from the gitHooks key of vite.config.ts", ...lines],
    Arr.map(Str.concat("\n")),
    Arr.join(""),
  );

const writeFiles = (root: string, files: Files): Effect.Effect<void, never, Services> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1, discard: true },
    );
  }).pipe(Effect.orDie);

const directoryWith = (files: Files): Effect.Effect<string, never, Services> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-git-hooks-" }).pipe(Effect.orDie);
    yield* writeFiles(root, files);
    return root;
  });

const git = (root: string, ...args: readonly string[]): Effect.Effect<string, never, Services> =>
  run("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
    cwd: root,
  }).pipe(Effect.orDie);

const repositoryWith = (files: Files): Effect.Effect<string, never, Services> =>
  directoryWith({ ...DISPATCHER, ...files }).pipe(Effect.tap((root) => git(root, "init", "-q")));

const listedByGit = (root: string): Effect.Effect<string, never, Services> =>
  git(root, "status", "--porcelain", "--untracked-files=all", "--", HOOKS);

const filesIn = (root: string): Effect.Effect<Files, never, Services> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const names = yield* fs.readDirectory(path.join(root, HOOKS));
    const texts = yield* Effect.forEach(
      Arr.difference(names, ["_"]),
      (name) =>
        fs
          .readFileString(path.join(root, HOOKS, name))
          .pipe(Effect.map((text) => [name, text] as const)),
      { concurrency: 1 },
    );
    return Rec.fromEntries(texts);
  }).pipe(Effect.orDie);

const hooksIn = (root: string): Effect.Effect<Files, never, Services> =>
  filesIn(root).pipe(Effect.map(Rec.remove(".gitignore")));

/** @hime5 vpa-git-hooks.test.git-hooks.writes-from-config */
const writesFromConfig = Effect.gen(function* writes() {
  const root = yield* repositoryWith({});
  const commands = { "post-merge": ["vp install"], "pre-push": ["a", "b"] };
  const first = yield* writeGitHooks(root, commands);
  const second = yield* writeGitHooks(root, commands);
  const hooks = yield* hooksIn(root);
  const listed = yield* listedByGit(root);
  deepStrictEqual([first, second], [Option.some(TWO_HOOKS), Option.some(NONE_CHANGED)]);
  deepStrictEqual(hooks, { "post-merge": hook("vp install"), "pre-push": hook("a", "b") });
  deepStrictEqual(listed, "");
});

/** @hime5 vpa-git-hooks.test.git-hooks.removes-dropped-hooks */
const removesDroppedHooks = Effect.gen(function* removes() {
  const root = yield* repositoryWith({});
  yield* writeGitHooks(root, { "post-merge": ["vp install"], "pre-push": ["a"] });
  yield* writeGitHooks(root, { "pre-push": ["a"] });
  const hooks = yield* hooksIn(root);
  deepStrictEqual(hooks, { "pre-push": hook("a") });
});

/** @hime5 vpa-git-hooks.test.git-hooks.keeps-hand-written-hooks */
const keepsHandWrittenHooks = Effect.gen(function* keeps() {
  const root = yield* repositoryWith({ ".vite-hooks/pre-commit": "by hand\n" });
  yield* writeGitHooks(root, { "pre-push": ["a"] });
  yield* writeGitHooks(root, {});
  const hooks = yield* hooksIn(root);
  const listed = yield* listedByGit(root);
  deepStrictEqual(hooks, { "pre-commit": "by hand\n" });
  deepStrictEqual(listed, "?? .vite-hooks/pre-commit");
});

/** @hime5 vpa-git-hooks.test.git-hooks.worktrees */
const worktrees = Effect.gen(function* linked() {
  const path = yield* Path.Path;
  const main = yield* repositoryWith({});
  const other = path.join(main, "other");
  yield* git(main, "commit", "-q", "--allow-empty", "-m", "start");
  yield* git(main, "worktree", "add", "-q", other);
  yield* writeFiles(other, { ...DISPATCHER, ".vite-hooks/pre-push": "by hand\n" });
  return [main, other] as const;
});

/** @hime5 vpa-git-hooks.test.git-hooks.leaves-other-worktrees */
const leavesOtherWorktrees = Effect.gen(function* leaves() {
  const [main, other] = yield* worktrees;
  yield* writeGitHooks(main, { "pre-push": ["a"], "post-merge": ["b"] });
  yield* writeGitHooks(other, { "commit-msg": ["c"] });
  const listed = yield* Effect.forEach([main, other], listedByGit, { concurrency: 1 });
  yield* writeGitHooks(main, { "post-merge": ["b"] });
  const hooks = yield* Effect.forEach([main, other], hooksIn, { concurrency: 1 });
  deepStrictEqual(listed, ["", "?? .vite-hooks/pre-push"]);
  deepStrictEqual(hooks, [
    { "post-merge": hook("b") },
    { "commit-msg": hook("c"), "pre-push": "by hand\n" },
  ]);
});

/** @hime5 vpa-git-hooks.test.git-hooks.keeps-the-open-script */
const keepsTheOpenScript = Effect.gen(function* open() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* directoryWith(DISPATCHER);
  yield* writeGitHooks(root, { "pre-push": ["old"] });
  const running = yield* fs.open(path.join(root, HOOKS, "pre-push"));
  yield* writeGitHooks(root, { "pre-push": ["new"] });
  const bytes = yield* running.readAlloc(ONE_KIBIBYTE).pipe(Effect.flatMap(Effect.fromOption));
  deepStrictEqual(new TextDecoder().decode(bytes), hook("old"));
});

/** @hime5 vpa-git-hooks.test.git-hooks.hides-its-drafts */
const hidesItsDrafts = Effect.gen(function* drafts() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* repositoryWith({});
  yield* writeGitHooks(root, { "pre-push": ["old"] });
  const written = yield* Deferred.make<string>();
  const stops = FileSystem.FileSystem.of({
    ...fs,
    rename: (draft) => Deferred.succeed(written, draft).pipe(Effect.andThen(Effect.never)),
  });
  yield* writeGitHooks(root, { "pre-push": ["new"] }).pipe(
    Effect.provideService(FileSystem.FileSystem, stops),
    Effect.forkScoped,
  );
  const draft = yield* Deferred.await(written);
  const listed = yield* git(root, "status", "--porcelain", "--untracked-files=all");
  const text = yield* fs.readFileString(draft);
  deepStrictEqual([listed, text], ["", hook("new")]);
});

/** @hime5 vpa-git-hooks.test.git-hooks.one */
const ONE = { "commit-msg": ["one"], "post-merge": ["one"], "pre-push": ["one"] };

/** @hime5 vpa-git-hooks.test.git-hooks.other */
const OTHER = { "commit-msg": ["other"], "post-checkout": ["other"], "pre-push": ["other"] };

const filesAfter = (commands: Commands): Effect.Effect<Files, never, Services> =>
  directoryWith(DISPATCHER).pipe(
    Effect.tap((root) => writeGitHooks(root, commands)),
    Effect.flatMap(filesIn),
    Effect.orDie,
  );

/** @hime5 vpa-git-hooks.test.git-hooks.in-use */
const IN_USE = PlatformError.systemError({
  _tag: "PermissionDenied",
  module: "FileSystem",
  method: "rename",
});

/** @hime5 vpa-git-hooks.test.git-hooks.move */
interface Move {
  readonly from: string;
  readonly to: string;
}

const refusing = (
  fs: FileSystem.FileSystem,
  isRefused: (move: Move) => Effect.Effect<boolean, PlatformError.PlatformError>,
): FileSystem.FileSystem =>
  FileSystem.FileSystem.of({
    ...fs,
    rename: (from, to) =>
      isRefused({ from, to }).pipe(
        Effect.filterOrFail(Bool.not, () => IN_USE),
        Effect.andThen(fs.rename(from, to)),
      ),
  });

/** @hime5 vpa-git-hooks.test.git-hooks.replaces-a-hook-in-use */
const replacesAHookInUse = Effect.gen(function* inUse() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* directoryWith(DISPATCHER);
  yield* writeGitHooks(root, OTHER);
  const asOnWindows = refusing(fs, ({ to }) => fs.exists(to));
  yield* writeGitHooks(root, ONE).pipe(Effect.provideService(FileSystem.FileSystem, asOnWindows));
  const files = yield* filesIn(root);
  const wanted = yield* filesAfter(ONE);
  deepStrictEqual(files, wanted);
});

/** @hime5 vpa-git-hooks.test.git-hooks.keeps-a-hook-it-cannot-replace */
const keepsAHookItCannotReplace = Effect.gen(function* refused() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* directoryWith(DISPATCHER);
  yield* writeGitHooks(root, { "pre-push": ["old"] });
  const isFormer = Str.endsWith("-former");
  const refuses = refusing(fs, ({ from, to }) => Effect.succeed(!isFormer(from) && !isFormer(to)));
  const error = yield* writeGitHooks(root, { "pre-push": ["new"] }).pipe(
    Effect.provideService(FileSystem.FileSystem, refuses),
    Effect.flip,
  );
  const files = yield* filesIn(root);
  const wanted = yield* filesAfter({ "pre-push": ["old"] });
  strictEqual(error, IN_USE);
  deepStrictEqual(files, wanted);
});

/** @hime5 vpa-git-hooks.test.git-hooks.writes-over-another-install */
const writesOverAnotherInstall = Effect.gen(function* disturbed() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* directoryWith(DISPATCHER);
  const another = yield* writeGitHooks(root, OTHER).pipe(
    Effect.provideService(FileSystem.FileSystem, fs),
    Effect.provideService(Path.Path, path),
    Effect.asVoid,
    Effect.cached,
  );
  const disturbs = FileSystem.FileSystem.of({
    ...fs,
    rename: (draft, file) => {
      const isLast = path.basename(file) === "pre-push";
      return Effect.when(another, Effect.succeed(isLast)).pipe(
        Effect.andThen(fs.rename(draft, file)),
      );
    },
  });
  yield* writeGitHooks(root, ONE).pipe(Effect.provideService(FileSystem.FileSystem, disturbs));
  const files = yield* filesIn(root);
  const wanted = yield* filesAfter(ONE);
  deepStrictEqual(files, wanted);
});

/** @hime5 vpa-git-hooks.test.git-hooks.ends-in-one-result */
const endsInOneResult = Effect.gen(function* atOnce() {
  const alone = yield* Effect.forEach([ONE, OTHER], filesAfter, { concurrency: 1 });
  const root = yield* directoryWith(DISPATCHER);
  yield* Effect.all([writeGitHooks(root, ONE), writeGitHooks(root, OTHER)], {
    concurrency: "unbounded",
  }).pipe(
    Effect.andThen(filesIn(root)),
    Effect.tap((files) =>
      Effect.sync(() => {
        assertTrue(
          pipe(
            alone,
            Arr.some((result) => Equal.equals(result, files)),
          ),
        );
      }),
    ),
    Effect.repeat({ times: ROUNDS }),
  );
});

/** @hime5 vpa-git-hooks.test.git-hooks.writes-without-git */
const writesWithoutGit = Effect.gen(function* withoutGit() {
  const root = yield* directoryWith(DISPATCHER);
  yield* writeGitHooks(root, { "pre-push": ["a"] });
  const hooks = yield* hooksIn(root);
  deepStrictEqual(hooks, { "pre-push": hook("a") });
});

/** @hime5 vpa-git-hooks.test.git-hooks.skips-without-hooks */
const skipsWithoutHooks = Effect.gen(function* skips() {
  const root = yield* directoryWith({});
  const written = yield* writeGitHooks(root, { "pre-commit": ["vp staged"] });
  deepStrictEqual(written, Option.none());
});

const prePushWith = (root: string, refs: string): Effect.Effect<string, never, Services> =>
  Effect.gen(function* push() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const programs = yield* Config.String("PATH");
    const input = new TextEncoder().encode(refs);
    return yield* spawner.string(
      ChildProcess.make("sh", ["-e", `${HOOKS}/pre-push`, "origin"], {
        cwd: root,
        env: { PATH: `${root}/bin:${programs}` },
        extendEnv: true,
        stdin: Stream.make(input),
      }),
    );
  }).pipe(Effect.orDie);

/** @hime5 vpa-git-hooks.test.git-hooks.shares-refs-with-lfs */
const sharesRefsWithLfs = Effect.gen(function* lfs() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* directoryWith({
    ...DISPATCHER,
    ".gitattributes": "*.png filter=lfs diff=lfs merge=lfs -text\n",
    "bin/git": '#!/bin/sh\necho "git $*"\ncat\n',
  });
  yield* fs.chmod(`${root}/bin/git`, EXECUTABLE);
  yield* writeGitHooks(root, { "pre-push": ["echo checks", "cat"] });
  const refs = "HEAD@{$HOME} 1 refs/heads/`a` 0\nrefs/tags/b 2 refs/tags/b 0\n";
  const printed = yield* prePushWith(root, refs);
  const hooks = yield* hooksIn(root);
  deepStrictEqual(printed, `git lfs pre-push origin\n${refs}checks\n${refs}`);
  deepStrictEqual(
    new Set(Rec.keys(hooks)),
    new Set(["post-checkout", "post-commit", "post-merge", "pre-push"]),
  );
});

/** @hime5 vpa-git-hooks.test.git-hooks.reads-attributes */
const readsAttributes = Effect.gen(function* attributes() {
  const root = yield* directoryWith({ ...DISPATCHER, ".gitattributes": "# *.png filter=lfs\n" });
  yield* writeGitHooks(root, { "pre-push": ["a"] });
  const hooks = yield* hooksIn(root);
  deepStrictEqual(hooks, { "pre-push": hook("a") });
});

layer(fixtureLayer, { excludeTestServices: true })("writing git hooks", (it) => {
  it.effect("writes each hook of gitHooks and hides it from git", () => writesFromConfig);

  it.effect("removes a hook that gitHooks no longer lists", () => removesDroppedHooks);

  it.effect("keeps a hook written by hand and lets git list it", () => keepsHandWrittenHooks);

  it.effect("leaves the hooks of other worktrees alone", () => leavesOtherWorktrees);

  it.effect("writes the hooks where git knows no repository", () => writesWithoutGit);

  it.effect("writes nothing when the repository has no .vite-hooks", () => skipsWithoutHooks);

  it.effect("gives the pushed refs to git lfs and to the commands", () => sharesRefsWithLfs);

  it.effect("adds no git lfs for an attribute in a comment", () => readsAttributes);
});

layer(fixtureLayer, { excludeTestServices: true })(
  "writing git hooks beside other programs",
  (it) => {
    it.effect("leaves the script of a running hook as it was", () => keepsTheOpenScript);

    it.effect("replaces a hook in use where the system refuses to", () => replacesAHookInUse);

    it.effect("keeps a hook that it cannot replace", () => keepsAHookItCannotReplace);

    it.effect(
      "goes over the hooks again when another install wrote in between",
      () => writesOverAnotherInstall,
    );

    it.effect("ends in the hooks of one of two installs at the same time", () => endsInOneResult);

    it.effect("shows git nothing when it stops in the middle", () => hidesItsDrafts);
  },
);
