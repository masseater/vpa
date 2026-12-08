import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import type { FileSystem, Path } from "effect";

import { vpaCacheDirectory } from "#/cache.ts";
import { loadViteConfig } from "#/vite-config/index.ts";

import { findExecutable } from "./find-executable.ts";
import { installOne } from "./install-one.ts";
import type { InstallError, InstallServices, Installed } from "./install-one.ts";
import { linkExecutable } from "./link-bin.ts";
import type { Executable } from "./link-bin.ts";
import { readLock, writeLock } from "./lock.ts";
import type { Lock } from "./lock.ts";
import { planTools } from "./plan.ts";
import type { Planned } from "./plan.ts";
import { resolveAsset } from "./resolve-asset.ts";
import { decodeSection, toolsEnabled } from "./section.ts";

/**
 * How many tools are resolved, installed and searched for executables at once.
 * @hime5 vite-plus-adopt.install-tools.concurrency
 */
const CONCURRENCY = 4;

/** Finds each command an installed tool provides inside its unpacked directory. */
const executablesOf = ({
  planned,
  directory,
}: Installed): Effect.Effect<
  readonly Executable[],
  InstallError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.forEach(
    planned.bins,
    (name) =>
      findExecutable(directory)(name).pipe(Effect.map((target): Executable => ({ name, target }))),
    { concurrency: 1 },
  );

/**
 * Writes newly learned asset checksums into the lock file, leaving it untouched when nothing
 * changed.
 */
const record =
  (root: string, lock: Lock) =>
  (
    installed: readonly Installed[],
  ): Effect.Effect<void, InstallError, FileSystem.FileSystem | Path.Path> => {
    const recorded = pipe(
      installed,
      Arr.flatMap(({ recorded: entries }) => Rec.toEntries(entries)),
      Arr.filter(
        ([url, sha256]) => !Option.exists(Rec.get(lock, url), (pinned) => pinned === sha256),
      ),
    );
    if (Arr.isReadonlyArrayEmpty(recorded)) {
      return Effect.void;
    }
    return writeLock(root)({ ...lock, ...Rec.fromEntries(recorded) });
  };

/**
 * Reads the tools section of vite.config.ts and plans the downloads for this platform, or nothing
 * when tools are off or absent.
 * @internal
 */
export const plannedTools = (
  root: string,
): Effect.Effect<
  Option.Option<readonly Planned[]>,
  InstallError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function* plan() {
    const config = yield* loadViteConfig(root);
    const enabled = yield* toolsEnabled;
    const raw = Option.fromNullishOr(config.tools);
    if (Option.isNone(raw) || !enabled) {
      return Option.none();
    }
    const section = yield* decodeSection(raw.value);
    const planned = yield* planTools(section, `${process.platform}-${process.arch}`);
    return Option.some(planned);
  });

/**
 * Resolves, downloads and links every planned tool, records new checksums and counts the linked
 * executables.
 */
const installAll = (
  root: string,
  planned: readonly Planned[],
): Effect.Effect<number, InstallError, InstallServices> =>
  Effect.gen(function* installPlanned() {
    const lock = yield* readLock(root);
    const cache = yield* vpaCacheDirectory("tools");
    const installed = yield* Effect.forEach(
      planned,
      (tool) =>
        resolveAsset(lock)(tool).pipe(
          Effect.flatMap((resolved) => installOne(cache, lock, resolved)),
        ),
      { concurrency: CONCURRENCY },
    );
    yield* record(root, lock)(installed);
    const found = yield* Effect.forEach(installed, executablesOf, { concurrency: CONCURRENCY });
    const executables = Arr.flatten(found);
    yield* Effect.forEach(executables, linkExecutable(root), { concurrency: 1, discard: true });
    return Arr.length(executables);
  });

/**
 * Entry point that installs the configured tools and reports how many executables it linked, if any
 * were configured.
 * @internal
 */
export const installTools = (
  root: string,
): Effect.Effect<Option.Option<number>, InstallError, InstallServices> =>
  plannedTools(root).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeedNone,
        onSome: (planned) => installAll(root, planned).pipe(Effect.asSome),
      }),
    ),
  );
