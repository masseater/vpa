import { once } from "@r_masseater/quinvaro";
import { Option, Array as Arr, String as Str, pipe } from "effect";
import type { SourceFile } from "tsrs/ast";
import { serverFS } from "tsrs/fs";
import type { FileSystemCallbacks, FileSystemEntries } from "tsrs/fs";
import { API } from "tsrs/sync";
import type { ScriptKind } from "tsrs/sync";

import { dual3 } from "#/upstream-modules/typescript/dual.ts";

import { ensureTrailingDirectorySeparator } from "./paths/index.ts";
import type { ResolverHost } from "./resolution/index.ts";

/** @hime5 vpa-attw.ts-api.virtual-file-system */
export interface VirtualFileSystem extends ResolverHost {
  readonly listFiles: () => readonly string[];
}

/** @hime5 vpa-attw.ts-api.mount */
interface Mount {
  readonly fileSystem: VirtualFileSystem;
  readonly path: string;
}

/** @hime5 vpa-attw.ts-api.mounted-file-system */
export interface MountedFileSystem {
  readonly fileSystem: VirtualFileSystem;
  readonly root: string;
}

/** @hime5 vpa-attw.ts-api.mount-root */
const MOUNT_ROOT = "/attw";

/** @hime5 vpa-attw.ts-api.separator */
const SEPARATOR = "/";

/** @hime5 vpa-attw.ts-api.start */
const START = 0;

/** @hime5 vpa-attw.ts-api.earliest-mount */
const EARLIEST_MOUNT = 1;

/** @hime5 vpa-attw.ts-api.mount-step */
const MOUNT_STEP = 1;

/** @hime5 vpa-attw.ts-api.mount-directory */
const MOUNT_DIRECTORY = Str.slice(SEPARATOR.length)(MOUNT_ROOT);

class MountTable {
  readonly #references = new Map<string, WeakRef<VirtualFileSystem>>();

  #last = START;

  public readonly add = (fileSystem: VirtualFileSystem): string => {
    this.#last += MOUNT_STEP;
    const id = String(this.#last);
    for (const collected of pipe([...this.#references.keys()], Arr.difference(this.ids()))) {
      this.#references.delete(collected);
    }
    this.#references.set(id, new WeakRef(fileSystem));
    return id;
  };

  public readonly lookup = (id: string): Option.Option<VirtualFileSystem> =>
    Option.fromUndefinedOr(this.#references.get(id)).pipe(
      Option.flatMap((reference) => Option.fromUndefinedOr(reference.deref())),
    );

  public readonly ids = (): string[] =>
    pipe(
      [...this.#references.keys()],
      Arr.filter((id) => Option.isSome(this.lookup(id))),
    );
}

/** @hime5 vpa-attw.ts-api.mounts */
const mounts = new MountTable();

const mountOf = (path: string): Option.Option<Mount> => {
  if (!Str.startsWith(`${MOUNT_ROOT}${SEPARATOR}`)(path)) {
    return Option.none();
  }
  const rest = Str.slice(MOUNT_ROOT.length + SEPARATOR.length)(path);
  const id = Str.indexOf(SEPARATOR)(rest).pipe(
    Option.filter((index) => index >= EARLIEST_MOUNT),
    Option.match({
      onNone: () => rest,
      onSome: (index) => Str.slice(START, index)(rest),
    }),
  );
  const inner = Option.liftPredicate(
    Str.slice(id.length)(rest),
    (remainder) => remainder.length > START,
  );
  return mounts
    .lookup(id)
    .pipe(
      Option.map((fileSystem) => ({ fileSystem, path: Option.getOrElse(inner, () => SEPARATOR) })),
    );
};

const uniqueEntries = (names: readonly string[]): string[] => [...new Set(names)];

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

/** @hime5 vpa-attw.ts-api.ancestor-directories */
const ANCESTOR_DIRECTORIES: ReadonlyMap<string, () => readonly string[]> = new Map([
  [SEPARATOR, (): readonly string[] => [MOUNT_DIRECTORY]],
  [MOUNT_ROOT, mounts.ids],
]);

const ancestorEntries = (path: string): FileSystemEntries => ({
  files: [],
  directories: Option.fromNullishOr(ANCESTOR_DIRECTORIES.get(path)).pipe(
    Option.map((directories) => [...directories()]),
    Option.getOrElse((): string[] => []),
  ),
  symlinks: [],
});

const isMountAncestor = (path: string): boolean =>
  path === SEPARATOR || path === MOUNT_ROOT || Option.isSome(mountOf(`${path}${SEPARATOR}`));

/** @hime5 vpa-attw.ts-api.routed-file-system */
const routedFileSystem: FileSystemCallbacks = {
  fileExists: (path) =>
    Option.exists(mountOf(path), (mount) => mount.fileSystem.fileExists(mount.path)),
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

export const sharedApi = once(
  () => new API({ cwd: SEPARATOR, useCaseSensitiveFileNames: true, fs: routedFileSystem }),
);

export const mount = (fileSystem: VirtualFileSystem): MountedFileSystem => ({
  fileSystem,
  root: `${MOUNT_ROOT}${SEPARATOR}${mounts.add(fileSystem)}`,
});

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
