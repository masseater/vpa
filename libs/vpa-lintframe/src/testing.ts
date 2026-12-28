import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { checkSettings } from "@r_masseater/vpa/run";
import { Effect, FileSystem, Match, Path, Record as Rec } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type LinterTool<Settings> = ReturnType<typeof defineTool<string, Settings, unknown>>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-lintframe.testing.failure */
type Failure =
  | Effect.Error<typeof installAll>
  | Effect.Error<ReturnType<FileSystem.FileSystem["readFile"]>>;

/** @hime5 vpa-lintframe.testing.files */
type Files = Readonly<Record<string, string | Uint8Array>>;

interface LintFiles<Settings> {
  readonly files: Files;
  readonly settings: Settings;
  readonly selected?: readonly string[];
}

interface TestRepository<Settings> {
  readonly root: string;
  readonly write: (files: Files) => Effect.Effect<void, Failure, ToolServices>;
  readonly lint: (
    settings: Settings,
    selected?: readonly string[],
  ) => Effect.Effect<readonly Finding[], Failure, ToolServices>;
}

/** @hime5 vpa-lintframe.testing.encoder */
const ENCODER = new TextEncoder();

const bytesOf = (content: string | Uint8Array): Uint8Array =>
  Match.value(content).pipe(
    Match.when(Match.string, (text) => ENCODER.encode(text)),
    Match.orElse((bytes) => bytes),
  );

const writeIn =
  (root: string) =>
  (files: Files): Effect.Effect<void, Failure, ToolServices> =>
    Effect.gen(function* write() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* Effect.forEach(
        Rec.toEntries(files),
        ([name, content]) => {
          const file = path.join(root, name);
          const bytes = bytesOf(content);
          return fs
            .makeDirectory(path.dirname(file), { recursive: true })
            .pipe(Effect.andThen(fs.writeFile(file, bytes)));
        },
        { concurrency: 1, discard: true },
      );
    });

/** @stability experimental */
export const testRepository = <Settings>(
  linter: LinterTool<Settings>,
  files: Files,
): Effect.Effect<TestRepository<Settings>, Failure, ToolServices | Scope.Scope> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped();
    const write = writeIn(root);
    yield* write(files);
    yield* spawner.exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    return {
      root,
      write,
      lint: (settings, selected = []) =>
        checkSettings(linter, { root, settings, selected }).pipe(
          Effect.map(({ findings }) => findings),
        ),
    };
  });

/** @stability experimental */
export const lintFiles = <Settings>(
  linter: LinterTool<Settings>,
  { files, settings, selected }: LintFiles<Settings>,
): Effect.Effect<readonly Finding[], Failure, ToolServices> =>
  testRepository(linter, files).pipe(
    Effect.flatMap(({ lint }) => lint(settings, selected)),
    Effect.scoped,
  );
