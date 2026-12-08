import { Option, String as Str, Function as Fn } from "effect";

import { createPackageJsonCache } from "./package-json.ts";
import { getDirectoryPath, toPath } from "./paths.ts";
import type {
  ModuleResolutionCache,
  ResolutionMode,
  ResolutionResult,
} from "./resolution-types.ts";
import { lastIndexUpTo } from "./text-search.ts";

/**
 * Argument count at which the dual key builder is called with the module name first rather than
 * curried.
 * @hime5 vite-plus-adopt.resolution-cache.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Step that advances a character index by one while comparing two paths.
 * @hime5 vite-plus-adopt.resolution-cache.next
 */
const NEXT = 1;

/**
 * Index of the first character, where path comparison and slicing begin.
 * @hime5 vite-plus-adopt.resolution-cache.start
 */
const START = 0;

/**
 * Length of the filesystem root "/", the shortest directory a shared prefix may shrink to.
 * @hime5 vite-plus-adopt.resolution-cache.root-length
 */
const ROOT_LENGTH = 1;

/**
 * Joins a module name with its resolution mode so that ESM and CJS lookups of one name are cached
 * apart.
 */
export const modeKey: {
  (mode: Option.Option<ResolutionMode>): (name: string) => string;
  (name: string, mode: Option.Option<ResolutionMode>): string;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (name: string, mode: Option.Option<ResolutionMode>): string =>
    `${Option.getOrElse(mode, () => "")}|${name}`,
);

/** Path a resolution points at, preferring the original path before symlinks were followed. */
const resolvedFileNameOf = (result: ResolutionResult): Option.Option<string> =>
  result.resolvedModule.pipe(
    Option.map((module) => Option.getOrElse(module.originalPath, () => module.resolvedFileName)),
  );

/** Counts the leading characters two paths have in common. */
const sharedLength = (left: string, right: string): number => {
  const limit = Math.min(left.length, right.length);
  let index = START;
  while (index < limit && left[index] === right[index]) {
    index += NEXT;
  }
  return index;
};

/**
 * Tells whether the containing directory is itself an ancestor of the resolved file, ending at a
 * path boundary.
 */
const isWholeDirectoryShared = (
  directory: string,
  resolutionDirectory: string,
  index: number,
): boolean =>
  index === directory.length &&
  (resolutionDirectory.length === index || resolutionDirectory[index] === "/");

/**
 * Cuts a directory back to the last separator before a position, giving the deepest ancestor both
 * paths share.
 */
const enclosingDirectory = (directory: string, index: number): Option.Option<string> =>
  lastIndexUpTo(directory, "/", index - NEXT).pipe(
    Option.map((separator) => Str.slice(START, Math.max(separator, ROOT_LENGTH))(directory)),
  );

/**
 * Finds the deepest directory shared by the importing directory and the resolved file, beyond which
 * a non-relative result can no longer be reused.
 */
const getCommonPrefix = (directory: string, resolution: string): Option.Option<string> => {
  const resolutionDirectory = toPath(getDirectoryPath(resolution));
  const index = sharedLength(directory, resolutionDirectory);
  if (isWholeDirectoryShared(directory, resolutionDirectory, index)) {
    return Option.some(directory);
  }
  if (index < ROOT_LENGTH) {
    return Option.none();
  }
  return enclosingDirectory(directory, index);
};

/**
 * Lists the importing directory and its parents up to the shared prefix or an already cached one,
 * so a non-relative result is remembered for every directory that would resolve the same way.
 */
const ancestorsToCache = (
  path: string,
  result: ResolutionResult,
  isCached: (directory: string) => boolean,
): readonly string[] => {
  const commonPrefix = resolvedFileNameOf(result).pipe(
    Option.flatMap((fileName) => getCommonPrefix(path, fileName)),
  );
  const directories = [path];
  let current = path;
  let parent = getDirectoryPath(current);
  while (!Option.contains(commonPrefix, current) && parent !== current && !isCached(parent)) {
    directories.push(parent);
    current = parent;
    parent = getDirectoryPath(current);
  }
  return directories;
};

/** Two-level lookup of resolution results keyed by an outer and an inner string. */
interface ResultTables {
  readonly get: (outer: string, inner: string) => Option.Option<ResolutionResult>;
  readonly tableFor: (outer: string) => Map<string, ResolutionResult>;
}

/** Makes an empty two-level table of results whose inner maps are created on first write. */
const createResultTables = (): ResultTables => {
  const tables = new Map<string, Map<string, ResolutionResult>>();
  return {
    get: (outer, inner) =>
      Option.fromNullishOr(tables.get(outer)).pipe(
        Option.flatMap((table) => Option.fromNullishOr(table.get(inner))),
      ),
    tableFor: (outer): Map<string, ResolutionResult> => {
      const table = tables.getOrInsertComputed(outer, () => new Map<string, ResolutionResult>());
      return table;
    },
  };
};

/**
 * Builds the cache TypeScript resolution uses, keeping results per directory and non-relative
 * results shared across ancestor directories, as tsc does.
 */
export const createModuleResolutionCache = (): ModuleResolutionCache => {
  const perDirectory = createResultTables();
  const nonRelative = createResultTables();
  return {
    packageJson: createPackageJsonCache(),
    getFromDirectory: (key) => perDirectory.get(toPath(key.directory), modeKey(key.name, key.mode)),
    setForDirectory: (key, result): void => {
      perDirectory.tableFor(toPath(key.directory)).set(modeKey(key.name, key.mode), result);
    },
    getFromNonRelative: (key) =>
      nonRelative.get(modeKey(key.name, key.mode), toPath(key.directory)),
    setForNonRelative: (key, result): void => {
      const table = nonRelative.tableFor(modeKey(key.name, key.mode));
      const path = toPath(key.directory);
      if (table.has(path)) {
        return;
      }
      for (const directory of ancestorsToCache(path, result, (candidate) => table.has(candidate))) {
        table.set(directory, result);
      }
    },
  };
};
