import {
  Array as Arr,
  Boolean as Bool,
  Duration,
  Effect,
  FileSystem,
  Option,
  Path,
  Random,
  Record as Rec,
  pipe,
} from "effect";
import type { PlatformError } from "effect";

import { SettingsSchema } from "#/settings.ts";

import { ignoreTextOf, isWritten, scriptsOf, usesLfs } from "./scripts.ts";
import type { Commands, Script } from "./scripts.ts";

/** @hime5 vpa-git-hooks.git-hooks.hooks-directory */
const HOOKS_DIRECTORY = ".vite-hooks";

/** @hime5 vpa-git-hooks.git-hooks.attributes */
const ATTRIBUTES = ".gitattributes";

/** @hime5 vpa-git-hooks.git-hooks.ignore-file */
const IGNORE_FILE = ".gitignore";

/** @hime5 vpa-git-hooks.git-hooks.draft-prefix */
const DRAFT_PREFIX = ".draft-";

/** @hime5 vpa-git-hooks.git-hooks.none */
const NONE = 0;

/** @hime5 vpa-git-hooks.git-hooks.first-pause */
const FIRST_PAUSE = Duration.fromInputUnsafe("50 millis");

/** @hime5 vpa-git-hooks.git-hooks.pause-growth */
const PAUSE_GROWTH = 2;

/** @hime5 vpa-git-hooks.git-hooks.hook-names */
const HOOK_NAMES = Rec.keys(SettingsSchema.fields);

/** @hime5 vpa-git-hooks.git-hooks.changed */
type Changed = Effect.Effect<
  boolean,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path
>;

const readIfPresent = (
  file: string,
): Effect.Effect<Option.Option<string>, PlatformError.PlatformError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(file)),
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
  );

const removeIfWritten = (file: string): Changed =>
  Effect.gen(function* remove() {
    const current = yield* readIfPresent(file);
    const written = Option.exists(current, isWritten);
    if (written) {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.remove(file, { force: true });
    }
    return written;
  });

const takePlace = (
  draft: string,
  file: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* rename() {
    const fs = yield* FileSystem.FileSystem;
    const former = `${draft}-former`;
    const take = fs.rename(draft, file);
    const makeWayAndTake = Effect.gen(function* makeWay() {
      yield* Effect.ignore(fs.rename(file, former));
      yield* take.pipe(Effect.tapError(() => Effect.ignore(fs.rename(former, file))));
      yield* Effect.ignore(fs.remove(former, { force: true }));
    });
    yield* take.pipe(Effect.catchReason("PlatformError", "PermissionDenied", () => makeWayAndTake));
  });

const replace = (file: string, text: string): Changed =>
  Effect.gen(function* replaceOne() {
    const current = yield* readIfPresent(file);
    if (Option.contains(current, text)) {
      return false;
    }
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const draft = yield* fs.makeTempFileScoped({
      directory: path.dirname(file),
      prefix: DRAFT_PREFIX,
    });
    yield* fs.writeFileString(draft, text);
    yield* takePlace(draft, file);
    return true;
  }).pipe(Effect.scoped);

const writeOnce = (directory: string, scripts: readonly Script[]): Changed =>
  Effect.gen(function* once() {
    const path = yield* Path.Path;
    const names = pipe(
      scripts,
      Arr.map(({ name }) => name),
    );
    const removed = yield* Effect.forEach(
      Arr.difference(HOOK_NAMES, names),
      (name) => removeIfWritten(path.join(directory, name)),
      { concurrency: 1 },
    );
    const written = yield* Effect.forEach(
      [{ name: IGNORE_FILE, text: ignoreTextOf(names) }, ...scripts],
      ({ name, text }) => replace(path.join(directory, name), text),
      { concurrency: 1 },
    );
    return pipe([...removed, ...written], Arr.some(Boolean));
  });

const writeUntilSettled = (
  directory: string,
  scripts: readonly Script[],
  longestPause: Duration.Duration,
): Changed =>
  Effect.gen(function* settle() {
    const changed = yield* writeOnce(directory, scripts);
    if (!changed) {
      return false;
    }
    const disturbed = yield* writeOnce(directory, scripts);
    if (disturbed) {
      const part = yield* Random.next;
      yield* longestPause.pipe(Duration.times(part), Effect.sleep);
      yield* writeUntilSettled(directory, scripts, Duration.times(longestPause, PAUSE_GROWTH));
    }
    return true;
  });

/** @internal */
export const writeGitHooks = (
  root: string,
  commands: Commands,
): Effect.Effect<
  Option.Option<number>,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = path.join(root, HOOKS_DIRECTORY);
    const present = yield* fs.exists(directory);
    if (!present) {
      return Option.none();
    }
    const attributes = yield* readIfPresent(path.join(root, ATTRIBUTES));
    const scripts = scriptsOf(commands, Option.exists(attributes, usesLfs));
    const changed = yield* writeUntilSettled(directory, scripts, FIRST_PAUSE);
    return Option.some(Bool.match(changed, { onFalse: () => NONE, onTrue: () => scripts.length }));
  });
