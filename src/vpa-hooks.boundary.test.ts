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

/** @hime5 vite-plus-adopt.test.vpa-hooks.captured */
interface Captured {
  readonly exit: Exit.Exit<void, CommandError>;
  readonly output: string;
}

/** @hime5 vite-plus-adopt.test.vpa-hooks.history */
interface History {
  readonly files?: Readonly<Record<string, string>>;
  readonly commits?: readonly string[];
  readonly base?: string;
  readonly remoteRefs?: readonly (readonly string[])[];
}

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const manifest = (dependencies: Readonly<Record<string, string>>): string =>
  toJson({ name: "fixture", dependencies });

/** @hime5 vite-plus-adopt.test.vpa-hooks.config */
const CONFIG = lines(
  "export default {",
  '  commitlint: { rules: { "type-empty": [2, "never"] } },',
  '  dependencyRules: { banned: { "use the stack": ["left-pad"] } },',
  `  h56m: { extend: { path: "${betterleaks}" }, ignoredSecrets: ["0".repeat(64)] },`,
  '  textlint: { ignores: ["skip/**"], rules: {} },',
  "};",
);

/** @hime5 vite-plus-adopt.test.vpa-hooks.repository */
const REPOSITORY = {
  "vite.config.ts": CONFIG,
  "package.json": manifest({}),
  "pnpm-workspace.yaml": lines("packages:", "  - libs/*"),
  "libs/a/package.json": manifest({ effect: "4.1.2" }),
  "docs/guide.md": "# Guide\n",
  "skip/notes.md": "#Notes\n",
};

/** @hime5 vite-plus-adopt.test.vpa-hooks.origin-main */
const ORIGIN_MAIN: readonly (readonly string[])[] = [
  ["update-ref", "refs/remotes/origin/main", "HEAD"],
];

/** @hime5 vite-plus-adopt.test.vpa-hooks.leak */
const LEAK = Arr.join(["AKIA", "Z7XQ2JN4VBD3KPLM"], "");

/** @hime5 vite-plus-adopt.test.vpa-hooks.sha-length */
const SHA_LENGTH = 40;

/** @hime5 vite-plus-adopt.test.vpa-hooks.zero-sha */
const ZERO = pipe("0", Str.repeat(SHA_LENGTH));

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

const runPiped =
  (stdin: string) =>
  (root: string, args: readonly string[]): Effect.Effect<Captured, never, CommandServices> =>
    Effect.gen(function* capture() {
      const written = yield* Ref.make<readonly (string | Uint8Array)[]>([]);
      const stdout = Sink.collect<string | Uint8Array>().pipe(
        Sink.mapEffect((chunks) => Ref.set(written, chunks)),
      );
      const stdio = Stdio.layerTest({
        stdout: () => stdout,
        stdin: Stream.make(new TextEncoder().encode(stdin)),
      });
      const context = yield* Layer.build(stdio);
      const exit = yield* Effect.exit(runVpa(root, args).pipe(Effect.provideContext(context)));
      const chunks = yield* Ref.get(written);
      return { exit, output: pipe(chunks, Arr.filter(Predicate.isString), Arr.join("")) };
    }).pipe(Effect.scoped);

const failedChecksOf = (output: string): readonly string[] =>
  pipe(Str.split(output, "\n"), Arr.filter(Str.startsWith("✗ ")));

/** @hime5 vite-plus-adopt.test.vpa-hooks.refuses-refs-other-than-head */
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

/** @hime5 vite-plus-adopt.test.vpa-hooks.skips-the-merge-without-a-branch-update */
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

/** @hime5 vite-plus-adopt.test.vpa-hooks.scans-the-staged-changes */
const scansTheStagedChanges = Effect.gen(function* scansTheStagedChanges() {
  const root = yield* repositoryWith({
    files: { "clean.txt": "hello\n", "leak.txt": `${LEAK}\n` },
  });
  yield* runGit(root, ["add", "clean.txt"]);
  const clean = yield* runPiped("")(root, ["--staged"]);
  yield* runGit(root, ["add", "leak.txt"]);
  const leaked = yield* runPiped("")(root, ["--staged"]);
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

/** @hime5 vite-plus-adopt.test.vpa-hooks.scans-the-tree-of-a-shallow-clone */
const scansTheTreeOfAShallowClone = Effect.gen(function* scansTheTreeOfAShallowClone() {
  const clean = yield* shallowCloneOf({ "clean.txt": "hello\n" });
  const leaked = yield* shallowCloneOf({ "leak.txt": `${LEAK}\n` });
  const cleanRun = yield* runPiped("")(clean, []);
  const leakedRun = yield* runPiped("")(leaked, []);
  deepStrictEqual(failedChecksOf(cleanRun.output), []);
  deepStrictEqual(failedChecksOf(leakedRun.output), ["✗ h56m"]);
});

layer(fixtureLayer)("vpa hooks", (it) => {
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
