import { Array as Arr, Option, String as Str, pipe, Function as Fn } from "effect";

import { getRootLength, isRootedDiskPath } from "./path-roots.ts";

/**
 * Argument count at which the dual path helpers take the path first instead of returning a curried
 * function.
 * @hime5 vite-plus-adopt.paths.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Directory separator used in every normalized path.
 * @hime5 vite-plus-adopt.paths.separator
 */
const SEPARATOR = "/";

/**
 * Length of one separator character, also used as the step when walking path components.
 * @hime5 vite-plus-adopt.paths.root-length
 */
const ROOT_LENGTH = 1;

/**
 * Negative index meaning not found, also used as a slice end that drops the last element.
 * @hime5 vite-plus-adopt.paths.not-found
 */
const NOT_FOUND = -1;

/**
 * Index of the first component or character, and the length of an empty path.
 * @hime5 vite-plus-adopt.paths.first
 */
const FIRST = 0;

/**
 * Index of the second component, below which a parent segment cannot pop past the root.
 * @hime5 vite-plus-adopt.paths.second
 */
const SECOND = 1;

/**
 * Segment that steps up to the parent folder.
 * @hime5 vite-plus-adopt.paths.parent
 */
const PARENT = "..";

/**
 * Segment that refers to the current folder.
 * @hime5 vite-plus-adopt.paths.current
 */
const CURRENT = ".";

/**
 * Detects a doubled slash or a dot segment, meaning a path still needs normalizing.
 * @hime5 vite-plus-adopt.paths.relative-segment
 */
export const RELATIVE_SEGMENT = /\/\/|(?:^|\/)\.\.?(?:$|\/)/u;

/**
 * Module names that are bare current or parent folder references.
 * @hime5 vite-plus-adopt.paths.relative-names
 */
const RELATIVE_NAMES: ReadonlySet<string> = new Set([".", ".."]);

/**
 * Starts of a module name that make it relative to the importing file, with either separator.
 * @hime5 vite-plus-adopt.paths.relative-prefixes
 */
const RELATIVE_PREFIXES: readonly string[] = ["./", ".\\", "../", "..\\"];

/** Turns Windows backslashes into forward slashes so later steps handle one separator. */
export const normalizeSlashes = (path: string): string => Str.replaceAll("\\", SEPARATOR)(path);

/** Tells whether a path ends with a separator. */
export const hasTrailingDirectorySeparator = (path: string): boolean =>
  Str.endsWith(SEPARATOR)(path);

/** Drops a separator at the end of a path, if there is one. */
const removeTrailingDirectorySeparator = (path: string): string =>
  Option.liftPredicate(path, hasTrailingDirectorySeparator).pipe(
    Option.match({ onNone: () => path, onSome: (value) => Str.slice(FIRST, NOT_FOUND)(value) }),
  );

/** Appends a separator to a path unless it already ends with one. */
export const ensureTrailingDirectorySeparator = (path: string): string =>
  Option.liftPredicate(path, hasTrailingDirectorySeparator).pipe(
    Option.getOrElse(() => `${path}${SEPARATOR}`),
  );

/** Appends one path to another, letting a rooted second path replace the first. */
const combineTwo = (base: string, next: string): string => {
  if (next.length === FIRST) {
    return base;
  }
  const relative = normalizeSlashes(next);
  if (base.length === FIRST || getRootLength(relative) !== FIRST) {
    return relative;
  }
  return `${ensureTrailingDirectorySeparator(base)}${relative}`;
};

/** Joins paths left to right the way TypeScript does, where a rooted part restarts the result. */
export const combinePaths = (path: string, ...paths: readonly string[]): string =>
  Arr.reduce(paths, normalizeSlashes(path), combineTwo);

/** Splits a path into its root followed by its segments, dropping an empty last segment. */
const pathComponents = (path: string, rootLength: number): readonly string[] => {
  const rest = Str.split(Str.slice(rootLength)(path), SEPARATOR);
  const trimmed = Option.liftPredicate(rest, (parts) => Arr.last(parts).pipe(Option.contains("")));
  return [
    Str.slice(FIRST, rootLength)(path),
    ...Option.match(trimmed, {
      onNone: () => rest,
      onSome: (parts) => parts.slice(FIRST, NOT_FOUND),
    }),
  ];
};

/** Splits a path into its root and segments after unifying separators. */
export const getPathComponents = (path: string): readonly string[] => {
  const normalized = normalizeSlashes(path);
  return pathComponents(normalized, getRootLength(normalized));
};

/** Tells whether a segment is empty or a current folder reference and so changes nothing. */
const isNoopComponent = (component: string): boolean =>
  component.length === FIRST || component === CURRENT;

/**
 * Tells whether a parent segment can remove the previous segment, which holds when that segment is
 * a real name above the root.
 */
const canPopParent = (reduced: readonly string[]): boolean =>
  reduced.length > SECOND && Arr.last(reduced).pipe(Option.exists((last) => last !== PARENT));

/**
 * Tells whether an unresolvable parent segment is kept, as in a relative path, rather than dropped
 * at an absolute root.
 */
const keepsParent = (reduced: readonly string[]): boolean =>
  reduced.length > SECOND || reduced[FIRST] === "";

/**
 * Applies a parent segment to the segments so far, removing the last one, keeping the segment or
 * dropping it at the root.
 */
const applyParent = (reduced: readonly string[], component: string): readonly string[] => {
  if (canPopParent(reduced)) {
    return reduced.slice(FIRST, NOT_FOUND);
  }
  if (keepsParent(reduced)) {
    return [...reduced, component];
  }
  return reduced;
};

/** Adds one segment to the reduced list, skipping no-op segments and resolving parent segments. */
const reduceComponent = (reduced: readonly string[], component: string): readonly string[] => {
  if (isNoopComponent(component)) {
    return reduced;
  }
  if (component !== PARENT) {
    return [...reduced, component];
  }
  return applyParent(reduced, component);
};

/** Resolves dot and parent segments in a path's components while keeping its root. */
export const reducePathComponents = (components: readonly string[]): readonly string[] =>
  Arr.match(components, {
    onEmpty: (): readonly string[] => [],
    onNonEmpty: ([root, ...rest]) => Arr.reduce(rest, [root], reduceComponent),
  });

/** Joins a root and segments back into a path string. */
const getPathFromPathComponents = (components: readonly string[]): string =>
  Arr.match(components, {
    onEmpty: () => "",
    onNonEmpty: ([root, ...rest]) =>
      `${Option.liftPredicate(root, Str.isNonEmpty).pipe(Option.match({ onNone: () => "", onSome: ensureTrailingDirectorySeparator }))}${pipe(rest, Arr.join(SEPARATOR))}`,
  });

/** Resolves dot and parent segments of a path while keeping a trailing separator it had. */
const normalizeComponents = (path: string): string => {
  const normalized = getPathFromPathComponents(reducePathComponents(getPathComponents(path)));
  return Option.liftPredicate(
    normalized,
    (value) => value.length > FIRST && hasTrailingDirectorySeparator(path),
  ).pipe(Option.match({ onNone: () => normalized, onSome: ensureTrailingDirectorySeparator }));
};

/** Removes current folder segments cheaply before a full normalization is needed. */
const simplifyCurrentSegments = (path: string): string =>
  Str.replace(/^\.\//u, "")(Str.replaceAll("/./", SEPARATOR)(path));

/**
 * Produces TypeScript's normalized form of a path, doing the full component pass only when simpler
 * fixes leave relative segments.
 */
export const normalizePath = (path: string): string => {
  const slashed = normalizeSlashes(path);
  if (!RELATIVE_SEGMENT.test(slashed)) {
    return slashed;
  }
  const simplified = simplifyCurrentSegments(slashed);
  if (!RELATIVE_SEGMENT.test(simplified)) {
    return simplified;
  }
  return normalizeComponents(simplified);
};

/** Returns the folder part of a path, keeping the root when nothing else is left. */
export const getDirectoryPath = (path: string): string => {
  const slashed = normalizeSlashes(path);
  const rootLength = getRootLength(slashed);
  if (rootLength === slashed.length) {
    return slashed;
  }
  const trimmed = removeTrailingDirectorySeparator(slashed);
  const end = Option.match(Str.lastIndexOf(SEPARATOR)(trimmed), {
    onNone: () => rootLength,
    onSome: (separator) => Math.max(rootLength, separator),
  });
  return Str.slice(FIRST, end)(trimmed);
};

/** Returns the last segment of a path, or empty text for a bare root. */
export const getBaseFileName = (path: string): string => {
  const slashed = normalizeSlashes(path);
  if (getRootLength(slashed) === slashed.length) {
    return "";
  }
  const trimmed = removeTrailingDirectorySeparator(slashed);
  const rootLength = getRootLength(trimmed);
  const start = Option.match(Str.lastIndexOf(SEPARATOR)(trimmed), {
    onNone: () => rootLength,
    onSome: (separator) => Math.max(rootLength, separator + ROOT_LENGTH),
  });
  return Str.slice(start)(trimmed);
};

/** Resolves a path against a current folder and normalizes the result. */
export const getNormalizedAbsolutePath: {
  (currentDirectory: string): (path: string) => string;
  (path: string, currentDirectory: string): string;
} = Fn.dual(DATA_FIRST_ARITY, (path: string, currentDirectory: string): string => {
  const components = getPathComponents(combinePaths(currentDirectory, path));
  return getPathFromPathComponents(reducePathComponents(components));
});

/** Turns a file name into the canonical lowercase key used for caches and comparisons. */
export const toPath = (fileName: string): string =>
  Option.liftPredicate(fileName, isRootedDiskPath).pipe(
    Option.match({
      onNone: () => getNormalizedAbsolutePath(fileName, SEPARATOR),
      onSome: normalizePath,
    }),
    Str.toLowerCase,
  );

/**
 * Visits a folder and each folder above it until the visitor finds something or the root is
 * reached.
 */
export const forEachAncestorDirectory: {
  <Found>(
    visit: (ancestor: string) => Option.Option<Found>,
  ): (directory: string) => Option.Option<Found>;
  <Found>(
    directory: string,
    visit: (ancestor: string) => Option.Option<Found>,
  ): Option.Option<Found>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  <Found>(
    directory: string,
    visit: (ancestor: string) => Option.Option<Found>,
  ): Option.Option<Found> => {
    let current = directory;
    for (;;) {
      const result = visit(current);
      const parent = getDirectoryPath(current);
      if (Option.isSome(result) || parent === current) {
        return result;
      }
      current = parent;
    }
  },
);

/** Tells whether a module name explicitly starts from the current or parent folder. */
export const pathIsRelative = (path: string): boolean =>
  RELATIVE_NAMES.has(path) ||
  pipe(
    RELATIVE_PREFIXES,
    Arr.some((prefix) => Str.startsWith(prefix)(path)),
  );

/**
 * Tells whether a module name points at a file path rather than a package, being relative or
 * rooted.
 */
export const isExternalModuleNameRelative = (moduleName: string): boolean =>
  pathIsRelative(moduleName) || isRootedDiskPath(moduleName);

/** Counts the leading components two paths have in common. */
const sharedPrefixLength = (from: readonly string[], to: readonly string[]): number => {
  const limit = Math.min(from.length, to.length);
  let index = FIRST;
  while (index < limit && from[index] === to[index]) {
    index += ROOT_LENGTH;
  }
  return index;
};

/**
 * Expresses a target path relative to a folder, climbing with parent segments past their shared
 * part.
 */
export const getRelativePathFromDirectory: {
  (to: string): (fromDirectory: string) => string;
  (fromDirectory: string, to: string): string;
} = Fn.dual(DATA_FIRST_ARITY, (fromDirectory: string, to: string): string => {
  const from = reducePathComponents(getPathComponents(fromDirectory));
  const target = reducePathComponents(getPathComponents(to));
  const start = sharedPrefixLength(from, target);
  if (start === FIRST) {
    return getPathFromPathComponents(target);
  }
  return getPathFromPathComponents([
    "",
    ...Array.from({ length: from.length - start }, () => PARENT),
    ...target.slice(start),
  ]);
});

/** Tells whether a path lies inside a folder or is the folder itself. */
export const containsPath: {
  (child: string): (parent: string) => boolean;
  (parent: string, child: string): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (parent: string, child: string): boolean => {
  const parentComponents = reducePathComponents(getPathComponents(parent));
  const childComponents = reducePathComponents(getPathComponents(child));
  return (
    parent === child ||
    (childComponents.length >= parentComponents.length &&
      sharedPrefixLength(parentComponents, childComponents) === parentComponents.length)
  );
});
