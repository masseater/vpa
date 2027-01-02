import { run } from "@r_masseater/node-repo/process";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { checkSettings } from "@r_masseater/vpa/run";
import { Effect, FileSystem, Match, Path, Record as Rec } from "effect";
import type { Scope } from "effect";

import type { Finding, ToolServices } from "./tool-types.ts";

type LinterTool<Settings> = ReturnType<typeof defineTool<string, Settings, unknown>>;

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

const writeIn = (root: string): ((files: Files) => Effect.Effect<void, Failure, ToolServices>) =>
  Effect.fn(function* write(files: Files): Effect.fn.Return<void, Failure, ToolServices> {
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
export const testRepository: <Settings>(
  linter: LinterTool<Settings>,
  files: Files,
) => Effect.Effect<TestRepository<Settings>, Failure, ToolServices | Scope.Scope> = Effect.fn(
  function* testRepository<Settings>(
    linter: LinterTool<Settings>,
    files: Files,
  ): Effect.fn.Return<TestRepository<Settings>, Failure, ToolServices | Scope.Scope> {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped();
    const write = writeIn(root);
    yield* write(files);
    yield* run("git", ["init", "-q"], { cwd: root });
    return {
      root,
      write,
      lint: (settings, selected = []) =>
        checkSettings(linter, { root, settings, selected }).pipe(
          Effect.map(({ findings }) => findings),
        ),
    };
  },
);

/** @stability experimental */
export const lintFiles = <Settings>(
  linter: LinterTool<Settings>,
  { files, settings, selected }: LintFiles<Settings>,
): Effect.Effect<readonly Finding[], Failure, ToolServices> =>
  testRepository(linter, files).pipe(
    Effect.flatMap(({ lint }) => lint(settings, selected)),
    Effect.scoped,
  );
