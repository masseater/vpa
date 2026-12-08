import { Option, Predicate, Array as Arr, String as Str, pipe } from "effect";
import type { SourceFile } from "tsrs/ast";
import { serverFS } from "tsrs/fs";
import type { FileSystemCallbacks, FileSystemEntries } from "tsrs/fs";
import { API } from "tsrs/sync";
import type { ScriptKind } from "tsrs/sync";

import { dual3 } from "#/dual.ts";

import { ensureTrailingDirectorySeparator } from "./paths.ts";

/**
 * An in-memory package tree that the TypeScript server can read, such as the files of an unpacked
 * tarball being checked.
 */
export interface VirtualFileSystem {
  readonly fileExists: (path: string) => boolean;
  readonly directoryExists: (path: string) => boolean;
  readonly readFile: (path: string) => Option.Option<string>;
  readonly listFiles: () => readonly string[];
}

/** A mounted package tree paired with the path inside it that a server request points at. */
interface Mount {
  readonly fileSystem: VirtualFileSystem;
  readonly path: string;
}

/**
 * A package tree registered with the shared TypeScript server, together with the directory it is
 * visible under.
 */
export interface MountedFileSystem {
  readonly fileSystem: VirtualFileSystem;
  readonly root: string;
}

/**
 * Directory under which every in-memory package tree appears to the shared TypeScript server.
 * @hime5 vite-plus-adopt.ts-api.mount-root
 */
const MOUNT_ROOT = "/attw";

/**
 * Path separator of the virtual paths the shared server sees, which also stands for the server's
 * root directory.
 * @hime5 vite-plus-adopt.ts-api.separator
 */
const SEPARATOR = "/";

/**
 * Index of the first character, used when slicing virtual paths.
 * @hime5 vite-plus-adopt.ts-api.start
 */
const START = 0;

/**
 * Smallest index a mount id may end at, and the step by which mount ids grow.
 * @hime5 vite-plus-adopt.ts-api.second
 */
const SECOND = 1;

/**
 * Name of the top-level directory that holds all mounts, as listed when the server reads the root.
 * @hime5 vite-plus-adopt.ts-api.mount-directory
 */
const MOUNT_DIRECTORY = Str.slice(SEPARATOR.length)(MOUNT_ROOT);

/**
 * Registry of the package trees mounted on the shared server by id, held weakly so a tree no longer
 * used can be collected.
 * @hime5 vite-plus-adopt.ts-api.mounts
 */
const mounts = new Map<string, WeakRef<VirtualFileSystem>>();

/**
 * Running source of ids for new mounts, so each mount gets its own directory.
 * @hime5 vite-plus-adopt.ts-api.mount-counter
 */
const counter = { next: 0 };

/**
 * Finds which mounted tree a virtual path belongs to and the path inside it, if that tree is still
 * alive.
 */
const mountOf = (path: string): Option.Option<Mount> => {
  if (!Str.startsWith(`${MOUNT_ROOT}${SEPARATOR}`)(path)) {
    return Option.none();
  }
  const rest = Str.slice(MOUNT_ROOT.length + SEPARATOR.length)(path);
  const id = Str.indexOf(SEPARATOR)(rest).pipe(
    Option.filter((index) => index >= SECOND),
    Option.match({
      onNone: () => rest,
      onSome: (index) => Str.slice(START, index)(rest),
    }),
  );
  const inner = Option.liftPredicate(
    Str.slice(id.length)(rest),
    (remainder) => remainder.length > START,
  );
  return Option.fromNullishOr(mounts.get(id)).pipe(
    Option.flatMap((reference) => Option.fromNullishOr(reference.deref())),
    Option.map((fileSystem) => ({ fileSystem, path: Option.getOrElse(inner, () => SEPARATOR) })),
  );
};

/** Drops repeated names from a directory listing. */
const uniqueEntries = (names: readonly string[]): string[] => [...new Set(names)];

/**
 * Lists the files and subdirectories directly under a directory of a mounted tree, derived from its
 * flat file list.
 */
const childEntries = (paths: readonly string[], directory: string): FileSystemEntries => {
  const prefix = ensureTrailingDirectorySeparator(directory);
  const children = pipe(
    paths,
    Arr.filter((path) => Str.startsWith(prefix)(path)),
    Arr.map((path) => Str.slice(prefix.length)(path)),
  );
  const nested = pipe(
    children,
    Arr.filter((child) => Str.includes(SEPARATOR)(child)),
  );
  return {
    files: uniqueEntries(
      pipe(
        children,
        Arr.filter((child) => !Str.includes(SEPARATOR)(child)),
      ),
    ),
    directories: uniqueEntries(
      pipe(
        nested,
        Arr.map((child) =>
          Option.match(Str.indexOf(SEPARATOR)(child), {
            onNone: () => child,
            onSome: (end) => Str.slice(START, end)(child),
          }),
        ),
      ),
    ),
    symlinks: [],
  };
};

/** Ids of the mounts whose package trees have not been collected yet. */
const liveMountIds = (): string[] =>
  pipe(
    [...mounts.entries()],
    Arr.filter(([, reference]) => Predicate.isNotUndefined(reference.deref())),
    Arr.map(([id]) => id),
  );

/**
 * Listings of the directories above the mounts, so the server can walk from its root down to each
 * mounted tree.
 * @hime5 vite-plus-adopt.ts-api.ancestor-directories
 */
const ANCESTOR_DIRECTORIES: ReadonlyMap<string, () => readonly string[]> = new Map([
  [SEPARATOR, (): readonly string[] => [MOUNT_DIRECTORY]],
  [MOUNT_ROOT, liveMountIds],
]);

/** Directory listing of a path above the mounts, empty for any other path. */
const ancestorEntries = (path: string): FileSystemEntries => ({
  files: [],
  directories: Option.fromNullishOr(ANCESTOR_DIRECTORIES.get(path)).pipe(
    Option.map((directories) => [...directories()]),
    Option.getOrElse((): string[] => []),
  ),
  symlinks: [],
});

/**
 * Tells whether a path is the root, the mount directory or a mount's own directory, all of which
 * exist without a backing tree.
 */
const isMountAncestor = (path: string): boolean =>
  path === SEPARATOR || path === MOUNT_ROOT || Option.isSome(mountOf(`${path}${SEPARATOR}`));

/**
 * File system callbacks for the shared server that send each request to the mounted tree its path
 * falls in, and refuse writes.
 * @hime5 vite-plus-adopt.ts-api.routed-file-system
 */
const routedFileSystem: FileSystemCallbacks = {
  fileExists: (path) =>
    Option.match(mountOf(path), {
      onNone: () => false,
      onSome: (mount) => mount.fileSystem.fileExists(mount.path),
    }),
  directoryExists: (path) =>
    Option.match(mountOf(path), {
      onNone: () => isMountAncestor(path),
      onSome: (mount) => mount.path === SEPARATOR || mount.fileSystem.directoryExists(mount.path),
    }),
  readFile: (path) =>
    Option.getOrUndefined(
      mountOf(path).pipe(Option.flatMap((mount) => mount.fileSystem.readFile(mount.path))),
    ),
  getAccessibleEntries: (path) =>
    Option.match(mountOf(path), {
      onNone: () => ancestorEntries(path),
      onSome: (mount) => childEntries(mount.fileSystem.listFiles(), mount.path),
    }),
  realpath: serverFS.identity,
  stat: serverFS.fakeStat,
  writeFile: serverFS.error,
  removeFile: serverFS.error,
};

/**
 * Lazily created TypeScript server shared by every check in the process, so it starts only once.
 * @hime5 vite-plus-adopt.ts-api.api-holder
 */
const holder: { api: Option.Option<API> } = { api: Option.none() };

/**
 * Returns the process-wide TypeScript server, starting it on first use over the routed in-memory
 * file system.
 */
export const sharedApi = (): API =>
  Option.getOrElse(holder.api, () => {
    const created = new API({
      cwd: SEPARATOR,
      useCaseSensitiveFileNames: true,
      fs: routedFileSystem,
    });
    holder.api = Option.some(created);
    return created;
  });

/**
 * Registers a package tree with the shared server under a fresh directory and drops registrations
 * whose trees were collected.
 */
export const mount = (fileSystem: VirtualFileSystem): MountedFileSystem => {
  counter.next += SECOND;
  const id = String(counter.next);
  for (const [key, reference] of mounts) {
    if (Predicate.isUndefined(reference.deref())) {
      mounts.delete(key);
    }
  }
  mounts.set(id, new WeakRef(fileSystem));
  return { fileSystem, root: `${MOUNT_ROOT}${SEPARATOR}${id}` };
};

/**
 * Parses source text into a syntax tree with the shared server, optionally forcing the script kind,
 * and releases the server's handle right away.
 */
export const parseSourceFile = dual3(
  (fileName: string, text: string, scriptKind: Option.Option<ScriptKind>): SourceFile => {
    const retained = sharedApi().createSourceFile(
      fileName,
      text,
      Option.match(scriptKind, { onNone: () => ({}), onSome: (kind) => ({ scriptKind: kind }) }),
    );
    const { sourceFile } = retained;
    retained.dispose();
    return sourceFile;
  },
);
