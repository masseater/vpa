import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { GitHooksSectionSchema } from "#/config/index.ts";
import { checksFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";
import { loadViteConfig } from "#/vite-config/index.ts";

/** @hime5 vite-plus-adopt.git-hooks.hooks-directory Directory at the repository root where Vite+ looks for the hook scripts it installs. */
const HOOKS_DIRECTORY = ".vite-hooks";

/** @hime5 vite-plus-adopt.git-hooks.attributes Git attributes file read to learn whether the repository uses Git LFS. */
const ATTRIBUTES = ".gitattributes";

/** @hime5 vite-plus-adopt.git-hooks.lfs-filter Pattern of an attributes line that routes files through Git LFS. */
const LFS_FILTER = /filter=lfs/u;

/** @hime5 vite-plus-adopt.git-hooks.lfs-hooks Hooks that Git LFS needs to run, added to the generated scripts when the repository uses LFS. */
const LFS_HOOKS: readonly string[] = ["post-checkout", "post-commit", "post-merge", "pre-push"];

/** @hime5 vite-plus-adopt.git-hooks.begin Marker line that opens the generated block in the git exclude file. */
const BEGIN = "# vite-plus-adopt git hooks: begin";

/** @hime5 vite-plus-adopt.git-hooks.end Marker line that closes the generated block in the git exclude file. */
const END = "# vite-plus-adopt git hooks: end";

/** @hime5 vite-plus-adopt.git-hooks.entry Path prefix of each generated script listed in the exclude block, so generated hooks stay untracked. */
const ENTRY = `/${HOOKS_DIRECTORY}/`;

/** @hime5 vite-plus-adopt.git-hooks.none Count of written scripts reported when the repository has no hooks directory. */
const NONE = 0;

/** @hime5 vite-plus-adopt.git-hooks.end-line Number of lines to drop after the block's content so the closing marker is removed too. */
const END_LINE = 1;

/** @internal */
export type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path;

/** @internal */
export type HookError = PlatformError.PlatformError | VpToolsError;

export type Commands = Readonly<Record<string, readonly string[] | undefined>>;

export interface Script {
  readonly name: string;
  readonly text: string;
}

const readIfPresent = (
  fs: FileSystem.FileSystem,
  file: string,
): Effect.Effect<Option.Option<string>> =>
  fs.readFileString(file).pipe(
    Effect.asSome,
    Effect.orElseSucceed(() => Option.none<string>()),
  );

const decodeHooks = (raw: unknown): Effect.Effect<Commands, VpToolsError> =>
  Schema.decodeUnknownEffect(GitHooksSectionSchema)(raw, { onExcessProperty: "error" }).pipe(
    Effect.mapError((failure) => checksFailed(`vite.config "gitHooks": ${failure.message}`)),
  );

const commandsFor = (commands: Commands, name: string): readonly string[] =>
  Option.getOrElse(Option.fromNullishOr(commands[name]), () => []);

const scriptOf =
  (commands: Commands, lfs: readonly string[]) =>
  (name: string): Script => ({
    name,
    text: pipe(
      Option.liftPredicate(`git lfs ${name} "$@"`, () => Arr.contains(lfs, name)),
      Option.toArray,
      Arr.appendAll(commandsFor(commands, name)),
      Arr.map(Str.concat("\n")),
      Arr.join(""),
    ),
  });

/** @internal */
export const scriptsOf = (commands: Commands, usesLfs: boolean): readonly Script[] => {
  const lfs = pipe(
    LFS_HOOKS,
    Arr.filter(() => usesLfs),
  );
  return pipe(Arr.dedupe([...Rec.keys(commands), ...lfs]), Arr.map(scriptOf(commands, lfs)));
};

/** @internal */
export const withoutBlock = (exclude: string): string => {
  const lines = Str.split(exclude, "\n");
  const before = pipe(
    lines,
    Arr.takeWhile((line) => line !== BEGIN),
  );
  const after = pipe(
    lines,
    Arr.dropWhile((line) => line !== END),
    Arr.drop(END_LINE),
  );
  return pipe([...before, ...after], Arr.join("\n"));
};

/** @internal */
export const generatedNames = (exclude: string): readonly string[] =>
  pipe(
    Str.split(exclude, "\n"),
    Arr.dropWhile((line) => line !== BEGIN),
    Arr.takeWhile((line) => line !== END),
    Arr.filter(Str.startsWith(ENTRY)),
    Arr.map(Str.slice(ENTRY.length)),
  );

const blockOf = (scripts: readonly Script[]): string =>
  pipe(
    scripts,
    Arr.map(({ name }) => `${ENTRY}${name}`),
    (entries) => [BEGIN, ...entries, END],
    Arr.join("\n"),
  );

const excludeFileOf = (
  root: string,
): Effect.Effect<string, PlatformError.PlatformError, Services> =>
  Effect.gen(function* gitPath() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const path = yield* Path.Path;
    const relative = yield* spawner.string(
      ChildProcess.make("git", ["rev-parse", "--git-path", "info/exclude"], { cwd: root }),
    );
    return path.resolve(root, Str.trim(relative));
  });

const writeScript =
  (fs: FileSystem.FileSystem, directory: string, path: Path.Path) =>
  (script: Script): Effect.Effect<boolean, PlatformError.PlatformError> =>
    Effect.gen(function* one() {
      const file = path.join(directory, script.name);
      const current = yield* readIfPresent(fs, file);
      if (Option.contains(current, script.text)) {
        return false;
      }
      yield* fs.writeFileString(file, script.text);
      return true;
    });

const sectionOf = (root: string): Effect.Effect<readonly Script[], HookError, Services> =>
  Effect.gen(function* section() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const config = yield* loadViteConfig(root);
    const commands = yield* Option.fromNullishOr(config.gitHooks).pipe(
      Option.getOrElse(() => ({})),
      decodeHooks,
    );
    const attributes = yield* readIfPresent(fs, path.join(root, ATTRIBUTES));
    return scriptsOf(
      commands,
      Option.exists(attributes, (text) => LFS_FILTER.test(text)),
    );
  });

const removeStale = (
  directory: string,
  exclude: string,
  scripts: readonly Script[],
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* remove() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const current = pipe(
      scripts,
      Arr.map(({ name }) => name),
    );
    const stale = Arr.difference(generatedNames(exclude), current);
    yield* Effect.forEach(stale, (name) => fs.remove(path.join(directory, name), { force: true }), {
      concurrency: 1,
      discard: true,
    });
  });

const updateExclude = (
  excludeFile: string,
  exclude: string,
  scripts: readonly Script[],
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* update() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.dirname(excludeFile), { recursive: true });
    yield* fs.writeFileString(
      excludeFile,
      `${Str.trimEnd(withoutBlock(exclude))}\n${blockOf(scripts)}\n`,
    );
  });

const syncScripts = (
  root: string,
  scripts: readonly Script[],
): Effect.Effect<number, PlatformError.PlatformError, Services> =>
  Effect.gen(function* sync() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = path.join(root, HOOKS_DIRECTORY);
    const excludeFile = yield* excludeFileOf(root);
    const read = yield* readIfPresent(fs, excludeFile);
    const exclude = Option.getOrElse(read, () => "");
    yield* removeStale(directory, exclude, scripts);
    const written = yield* Effect.forEach(scripts, writeScript(fs, directory, path), {
      concurrency: 1,
    });
    yield* updateExclude(excludeFile, exclude, scripts);
    return pipe(written, Arr.filter(Boolean), Arr.length);
  });

/** @internal */
export const writeGitHooks = (root: string): Effect.Effect<number, HookError, Services> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const present = yield* fs.exists(path.join(root, HOOKS_DIRECTORY));
    if (!present) {
      return NONE;
    }
    const scripts = yield* sectionOf(root);
    return yield* syncScripts(root, scripts);
  });
