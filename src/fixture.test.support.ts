import {
  Effect,
  FileSystem,
  Path,
  Array as Arr,
  Record as Rec,
  pipe,
  Function as Fn,
  Stream,
} from "effect";
import type { Scope } from "effect";
import { Tar } from "effect/encoding";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/**
 * Argument count at which the dual git helpers of the test fixtures take the repository root first
 * instead of returning a curried function.
 * @hime5 vite-plus-adopt.test.fixture.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Effect services a test fixture needs to create a temporary git repository and run git in it.
 * @internal
 */
export type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/**
 * Writes each fixture file under a root, creating its parent folders, so a test starts from a known
 * tree.
 */
const writeFiles = (
  root: string,
  files: Readonly<Record<string, string>>,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* pipe(
      Rec.toEntries(files),
      (items) =>
        Effect.forEach(
          items,
          ([file, source]) => {
            const target = path.join(root, file);
            return fs
              .makeDirectory(path.dirname(target), { recursive: true })
              .pipe(Effect.andThen(fs.writeFileString(target, source)));
          },
          { concurrency: 1 },
        ),
      Effect.orDie,
    );
  });

/**
 * Creates a scoped temporary folder holding the given files and initializes a git repository in it
 * for a test.
 * @internal
 */
export const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs
      .makeTempDirectoryScoped({ prefix: "vite-plus-adopt-" })
      .pipe(Effect.orDie);
    yield* writeFiles(root, files);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

/**
 * Records a commit without changes in a fixture repository, with a fixed author, so tests can give
 * it history.
 * @internal
 */
export const commitEmpty: {
  (
    message: string,
  ): (root: string) => Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner>;
  (
    root: string,
    message: string,
  ): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (
    root: string,
    message: string,
  ): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner> =>
    Effect.gen(function* commit() {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      yield* spawner
        .exitCode(
          ChildProcess.make(
            "git",
            [
              "-c",
              "user.name=vite-plus-adopt",
              "-c",
              "user.email=vite-plus-adopt@example.com",
              "commit",
              "-q",
              "--allow-empty",
              "-m",
              message,
            ],
            { cwd: root },
          ),
        )
        .pipe(Effect.orDie);
    }),
);

/**
 * Runs an arbitrary git command in a fixture repository and dies if it cannot start.
 * @internal
 */
export const runGit: {
  (
    args: readonly string[],
  ): (root: string) => Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner>;
  (
    root: string,
    args: readonly string[],
  ): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (
    root: string,
    args: readonly string[],
  ): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner> =>
    Effect.gen(function* git() {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      yield* spawner.exitCode(ChildProcess.make("git", args, { cwd: root })).pipe(Effect.orDie);
    }),
);

/**
 * Joins rows into text ending with a newline, for writing fixture files line by line.
 * @internal
 */
export const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

/**
 * Source of a textlint rule that reports every string containing foo, used by tests to check that
 * custom rules are loaded and run.
 * @internal
 * @hime5 vite-plus-adopt.test.fixture.no-foo-rule
 */
export const NO_FOO_RULE = lines(
  "module.exports = (context) => ({",
  "  [context.Syntax.Str](node) {",
  '    if (context.getSource(node).includes("foo")) {',
  '      context.report(node, new context.RuleError("foo is not allowed"));',
  "    }",
  "  },",
  "});",
);

/**
 * Packs fixture files into a gzip-compressed tarball with executable permissions, to stand in for a
 * downloaded archive in tests.
 * @internal
 */
export const tarGzArchive = (files: Readonly<Record<string, string>>): Effect.Effect<Uint8Array> =>
  Stream.fromIterable(
    pipe(
      Rec.toEntries(files),
      Arr.map(([name, source]) => Tar.file(name, source, { mode: 0o755 })),
    ),
  ).pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    Stream.mkUint8Array,
    Effect.flatMap((tar) =>
      Effect.promise(() =>
        new Response(new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"))).bytes(),
      ),
    ),
    Effect.orDie,
  );
