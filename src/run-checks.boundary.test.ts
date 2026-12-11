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

/** @hime5 vite-plus-adopt.test.run-checks.captured */
interface Captured {
  readonly exit: Exit.Exit<void, CommandError>;
  readonly output: string;
}

/** @hime5 vite-plus-adopt.test.run-checks.history */
interface History {
  readonly files?: Readonly<Record<string, string>>;
  readonly commits?: readonly string[];
  readonly base?: string;
  readonly remoteRefs?: readonly (readonly string[])[];
}

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const manifest = (dependencies: Readonly<Record<string, string>>): string =>
  toJson({ name: "fixture", dependencies });

/** @hime5 vite-plus-adopt.test.run-checks.config */
const CONFIG = lines(
  "export default {",
  '  commitlint: { rules: { "type-empty": [2, "never"] } },',
  '  dependencyRules: { banned: { "use the stack": ["left-pad"] } },',
  `  h56m: { extend: { path: "${betterleaks}" }, ignoredSecrets: ["0".repeat(64)] },`,
  '  textlint: { ignores: ["skip/**"], rules: {} },',
  "};",
);

/** @hime5 vite-plus-adopt.test.run-checks.repository */
const REPOSITORY = {
  "vite.config.ts": CONFIG,
  "package.json": manifest({}),
  "pnpm-workspace.yaml": lines("packages:", "  - libs/*"),
  "libs/a/package.json": manifest({ effect: "4.1.2" }),
  "docs/guide.md": "# Guide\n",
  "skip/notes.md": "#Notes\n",
};

/** @hime5 vite-plus-adopt.test.run-checks.origin-main */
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
    const root = yield* fs
      .makeTempDirectoryScoped({ prefix: "vite-plus-adopt-" })
      .pipe(Effect.orDie);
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

const failedChecksOf = (output: string): readonly string[] =>
  pipe(
    Str.split(output, "\n"),
    Arr.filter((line) => Str.startsWith("✗ ")(line)),
  );

/** @hime5 vite-plus-adopt.test.run-checks.commits-after-default-branch */
const checksOnlyCommitsAfterTheDefaultBranch = Effect.gen(
  function* checksOnlyCommitsAfterTheDefaultBranch() {
    const root = yield* repositoryWith({
      commits: ["feat: second"],
      base: "no type",
      remoteRefs: [
        ["update-ref", "refs/remotes/origin/trunk", "HEAD"],
        ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk"],
      ],
    });
    const { exit } = yield* run(root, []);
    assertTrue(Exit.isSuccess(exit));
  },
);

/** @hime5 vite-plus-adopt.test.run-checks.whole-history-without-remote */
const checksTheWholeHistoryWithoutARemote = Effect.gen(
  function* checksTheWholeHistoryWithoutARemote() {
    const root = yield* repositoryWith({
      commits: ["feat: second"],
      base: "no type",
      remoteRefs: [],
    });
    const { exit, output } = yield* run(root, []);
    assertFalse(Exit.isSuccess(exit));
    deepStrictEqual(failedChecksOf(output), ["✗ commitlint"]);
  },
);

layer(fixtureLayer)("commit range", (it) => {
  it.effect(
    "checks the commits after the remote's default branch, whatever its name",
    () => checksOnlyCommitsAfterTheDefaultBranch,
  );

  it.effect(
    "checks the whole history when there is no remote branch",
    () => checksTheWholeHistoryWithoutARemote,
  );
});
