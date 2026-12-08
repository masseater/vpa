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

/**
 * Directory at the repository root where Vite+ looks for the hook scripts it installs.
 * @hime5 vite-plus-adopt.git-hooks.hooks-directory
 */
const HOOKS_DIRECTORY = ".vite-hooks";

/**
 * Git attributes file read to learn whether the repository uses Git LFS.
 * @hime5 vite-plus-adopt.git-hooks.attributes
 */
const ATTRIBUTES = ".gitattributes";

/**
 * Pattern of an attributes line that routes files through Git LFS.
 * @hime5 vite-plus-adopt.git-hooks.lfs-filter
 */
const LFS_FILTER = /filter=lfs/u;

/**
 * Hooks that Git LFS needs to run, added to the generated scripts when the repository uses LFS.
 * @hime5 vite-plus-adopt.git-hooks.lfs-hooks
 */
const LFS_HOOKS: readonly string[] = ["post-checkout", "post-commit", "post-merge", "pre-push"];

/**
 * Marker line that opens the generated block in the git exclude file.
 * @hime5 vite-plus-adopt.git-hooks.begin
 */
const BEGIN = "# vite-plus-adopt git hooks: begin";

/**
 * Marker line that closes the generated block in the git exclude file.
 * @hime5 vite-plus-adopt.git-hooks.end
 */
const END = "# vite-plus-adopt git hooks: end";

/**
 * Path prefix of each generated script listed in the exclude block, so generated hooks stay
 * untracked.
 * @hime5 vite-plus-adopt.git-hooks.entry
 */
const ENTRY = `/${HOOKS_DIRECTORY}/`;

/**
 * Count of written scripts reported when the repository has no hooks directory.
 * @hime5 vite-plus-adopt.git-hooks.none
 */
const NONE = 0;

/**
 * Number of lines to drop after the block's content so the closing marker is removed too.
 * @hime5 vite-plus-adopt.git-hooks.end-line
 */
const END_LINE = 1;

/**
 * Platform services needed to read the config, run git and write the hook files.
 * @internal
 */
export type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path;

/**
 * Failures that can stop hook generation, from the file system or from an invalid config.
 * @internal
 */
export type HookError = PlatformError.PlatformError | VpToolsError;

/** Shell commands configured for each git hook in the vite.config gitHooks section. */
export type Commands = Readonly<Record<string, readonly string[] | undefined>>;

/** A hook file to write, with its hook name and shell body. */
export interface Script {
  readonly name: string;
  readonly text: string;
}

/** Reads a file as text, giving nothing when it is missing or unreadable. */
const readIfPresent = (
  fs: FileSystem.FileSystem,
  file: string,
): Effect.Effect<Option.Option<string>> =>
  fs.readFileString(file).pipe(
    Effect.asSome,
    Effect.orElseSucceed(() => Option.none<string>()),
  );

/** Validates the gitHooks section of vite.config, rejecting unknown keys. */
const decodeHooks = (raw: unknown): Effect.Effect<Commands, VpToolsError> =>
  Schema.decodeUnknownEffect(GitHooksSectionSchema)(raw, { onExcessProperty: "error" }).pipe(
    Effect.mapError((failure) => checksFailed(`vite.config "gitHooks": ${failure.message}`)),
  );

/** Gives the commands configured for one hook, or none. */
const commandsFor = (commands: Commands, name: string): readonly string[] =>
  Option.getOrElse(Option.fromNullishOr(commands[name]), () => []);

/**
 * Builds a hook body from the configured commands, prefixed by the Git LFS call when that hook
 * needs it.
 */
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

/**
 * Lists every hook script to generate, covering configured hooks and the LFS hooks when LFS is in
 * use.
 * @internal
 */
export const scriptsOf = (commands: Commands, usesLfs: boolean): readonly Script[] => {
  const lfs = pipe(
    LFS_HOOKS,
    Arr.filter(() => usesLfs),
  );
  return pipe(Arr.dedupe([...Rec.keys(commands), ...lfs]), Arr.map(scriptOf(commands, lfs)));
};

/**
 * Removes the generated marker block from exclude file text, keeping the lines around it.
 * @internal
 */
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

/**
 * Lists the hook names recorded in the generated block of the exclude file, which were written by
 * an earlier run.
 * @internal
 */
export const generatedNames = (exclude: string): readonly string[] =>
  pipe(
    Str.split(exclude, "\n"),
    Arr.dropWhile((line) => line !== BEGIN),
    Arr.takeWhile((line) => line !== END),
    Arr.filter(Str.startsWith(ENTRY)),
    Arr.map(Str.slice(ENTRY.length)),
  );

/** Renders the exclude file block that lists the generated scripts between the markers. */
const blockOf = (scripts: readonly Script[]): string =>
  pipe(
    scripts,
    Arr.map(({ name }) => `${ENTRY}${name}`),
    (entries) => [BEGIN, ...entries, END],
    Arr.join("\n"),
  );

/** Asks git where the repository's info/exclude file lives, which differs in worktrees. */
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

/** Writes one hook file unless it already holds the same text, reporting whether it changed. */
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

/** Loads vite.config and the attributes file and works out which hook scripts to generate. */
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

/** Deletes hook files an earlier run generated that the config no longer asks for. */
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

/** Rewrites the exclude file with a fresh block listing the generated scripts. */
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

/**
 * Brings the hooks directory and exclude block in line with the configured scripts and counts files
 * written.
 */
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

/**
 * Generates the hook scripts from vite.config into the hooks directory when that directory exists,
 * returning how many files changed.
 * @internal
 */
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
