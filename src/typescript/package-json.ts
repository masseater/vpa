import {
  MutableRef,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  Array as Arr,
  pipe,
  Function as Fn,
} from "effect";

import { dual3 } from "#/dual.ts";
import { parseJson } from "#/json.ts";

import { Messages, traceMessage } from "./messages.ts";
import { asRecord, resolvePackageJsonFieldWithTrace } from "./package-json-fields.ts";
import { combinePaths, forEachAncestorDirectory, toPath } from "./paths.ts";
import type {
  PackageId,
  PackageJsonCache,
  PackageJsonCacheEntry,
  PackageJsonContent,
  PackageJsonContents,
  PackageJsonInfo,
  PathAndExtension,
  Resolved,
  ResolutionState,
} from "./resolution-types.ts";

/**
 * Argument count at which the dual package scope lookup is called data-first, with the directory
 * before the resolution state.
 * @hime5 vite-plus-adopt.package-json.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * A package directory paired with the manifest path inside it, so cache and trace helpers report
 * the same file.
 */
interface PackageJsonLocation {
  readonly packageDirectory: string;
  readonly packageJsonPath: string;
}

/**
 * File name of the manifest looked for in each package directory.
 * @hime5 vite-plus-adopt.package-json.manifest-file-name
 */
const PACKAGE_JSON = "package.json";

/**
 * Directory segment that marks where installed packages live, used to find the folder peer
 * dependencies resolve from.
 * @hime5 vite-plus-adopt.package-json.node-modules-segment
 */
const NODE_MODULES = "node_modules";

/**
 * Width of the slash between a package directory and the path of a file inside it, skipped when
 * deriving the submodule name.
 * @hime5 vite-plus-adopt.package-json.separator-length
 */
const SEPARATOR_LENGTH = 1;

/**
 * Zero length, used to test for a missing submodule name and to slice from the start of a path.
 * @hime5 vite-plus-adopt.package-json.empty
 */
const EMPTY = 0;

/**
 * Leading UTF-8 byte order mark stripped from a manifest before parsing it as JSON.
 * @hime5 vite-plus-adopt.package-json.byte-order-mark
 */
const BYTE_ORDER_MARK = /^\uFEFF/u;

/**
 * Makes a lazy cell that computes an optional value on first use and returns the stored result
 * afterwards.
 */
const memo = <Value>(): ((compute: () => Option.Option<Value>) => Option.Option<Value>) => {
  const cell = MutableRef.make(Option.none<Option.Option<Value>>());
  return (compute) => {
    const value = MutableRef.get(cell).pipe(Option.getOrElse(compute));
    MutableRef.set(cell, Option.some(value));
    return value;
  };
};

/** Wraps parsed manifest JSON with lazily computed typesVersions paths and peer dependency text. */
const createContents = (packageJsonContent: PackageJsonContent): PackageJsonContents => ({
  packageJsonContent,
  versionPaths: memo(),
  peerDependencies: memo(),
});

/**
 * Makes a cache of found and missing manifests keyed by normalized path, shared across resolutions
 * like TypeScript's.
 */
export const createPackageJsonCache = (): PackageJsonCache => {
  const entries = new Map<string, PackageJsonCacheEntry>();
  return {
    get: (packageJsonPath) => Option.fromNullishOr(entries.get(toPath(packageJsonPath))),
    set: (packageJsonPath, entry): void => {
      entries.set(toPath(packageJsonPath), entry);
    },
  };
};

/** Parses manifest text as JSON after dropping a byte order mark. */
const parseText = (text: string): Option.Option<unknown> =>
  parseJson(Str.replace(BYTE_ORDER_MARK, "")(text));

/**
 * Reads and parses a manifest from the host, falling back to an empty object when it cannot be read
 * or parsed.
 */
const readJson = (path: string, state: ResolutionState): PackageJsonContent =>
  state.host.readFile(path).pipe(
    Option.flatMap((text) => parseText(text)),
    Option.map((value) => asRecord(value)),
    Option.getOrElse(() => ({})),
  );

/** Answers from a cached manifest lookup, tracing the cached hit or miss as TypeScript does. */
const reuseCachedWithTrace = (
  { packageDirectory, packageJsonPath }: PackageJsonLocation,
  entry: PackageJsonCacheEntry,
  state: ResolutionState,
): Option.Option<PackageJsonInfo> => {
  if (entry.kind === "found") {
    traceMessage(state, Messages.fileExistsCached, packageJsonPath);
    return Option.some({ packageDirectory, contents: entry.info.contents });
  }
  if (entry.missing.directoryExists) {
    traceMessage(state, Messages.fileDoesNotExistCached, packageJsonPath);
  }
  return Option.none();
};

/** Stores a manifest lookup result in the resolution's cache when one is configured. */
const remember = (
  state: ResolutionState,
  packageJsonPath: string,
  entry: PackageJsonCacheEntry,
): void => {
  for (const cache of Option.toArray(state.packageJsonCache)) {
    cache.set(packageJsonPath, entry);
  }
};

/** Reads an existing manifest, traces that it was found and caches the result. */
const cacheFoundWithTrace = (
  { packageDirectory, packageJsonPath }: PackageJsonLocation,
  state: ResolutionState,
): Option.Option<PackageJsonInfo> => {
  const contents = createContents(readJson(packageJsonPath, state));
  traceMessage(state, Messages.foundPackageJson, packageJsonPath);
  const info = { packageDirectory, contents };
  remember(state, packageJsonPath, { kind: "found", info });
  return Option.some(info);
};

/**
 * Checks the file system for a manifest in a directory and caches whether it was found or missing.
 */
const resolveAndCacheWithTrace = (
  location: PackageJsonLocation,
  state: ResolutionState,
): Option.Option<PackageJsonInfo> => {
  const { packageDirectory, packageJsonPath } = location;
  const directoryExists = state.host.directoryExists(packageDirectory);
  if (directoryExists && state.host.fileExists(packageJsonPath)) {
    return cacheFoundWithTrace(location, state);
  }
  if (directoryExists) {
    traceMessage(state, Messages.fileDoesNotExist, packageJsonPath);
  }
  remember(state, packageJsonPath, {
    kind: "missing",
    missing: { packageDirectory, directoryExists },
  });
  return Option.none();
};

/**
 * Finds and reads the manifest of a package directory through the cache, unless the caller only
 * records failures.
 */
export const resolvePackageJsonInfo = dual3(
  (
    packageDirectory: string,
    onlyRecordFailures: boolean,
    state: ResolutionState,
  ): Option.Option<PackageJsonInfo> => {
    if (onlyRecordFailures) {
      return Option.none();
    }
    const location = {
      packageDirectory,
      packageJsonPath: combinePaths(packageDirectory, PACKAGE_JSON),
    };
    return state.packageJsonCache.pipe(
      Option.flatMap((cache) => cache.get(location.packageJsonPath)),
      Option.match({
        onNone: () => resolveAndCacheWithTrace(location, state),
        onSome: (entry) => reuseCachedWithTrace(location, entry, state),
      }),
    );
  },
);

/**
 * Finds the nearest manifest in a directory or its ancestors, which decides the package that owns a
 * file.
 */
export const getPackageScopeForPath: {
  (state: ResolutionState): (directory: string) => Option.Option<PackageJsonInfo>;
  (directory: string, state: ResolutionState): Option.Option<PackageJsonInfo>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (directory: string, state: ResolutionState): Option.Option<PackageJsonInfo> =>
    forEachAncestorDirectory(directory, (ancestor) =>
      resolvePackageJsonInfo(ancestor, false, state),
    ),
);

/**
 * Resolves the installed version of one peer dependency and formats it as a package id suffix,
 * tracing failures.
 */
const peerVersion = (peer: string, nodeModules: string, state: ResolutionState): string =>
  resolvePackageJsonInfo(`${nodeModules}${peer}`, false, state).pipe(
    Option.match({
      onNone: () => {
        traceMessage(state, Messages.failedToFindPeerDependency, peer);
        return "";
      },
      onSome: (peerInfo) => {
        const version = String(peerInfo.contents.packageJsonContent["version"]);
        traceMessage(state, Messages.foundPeerDependency, peer, version);
        return `+${peer}@${version}`;
      },
    }),
  );

/**
 * Cuts a package directory back to the enclosing installed-packages folder where its peers live.
 */
const nodeModulesOf = (packageDirectory: string): string => {
  const end = Option.match(Str.lastIndexOf(NODE_MODULES)(packageDirectory), {
    onNone: () => packageDirectory.length,
    onSome: (index) => index + NODE_MODULES.length,
  });
  return `${Str.slice(EMPTY, end)(packageDirectory)}/`;
};

/** Builds the suffix listing the installed versions of every peer dependency of a package. */
const resolvePeerDependenciesWithTrace = (
  info: PackageJsonInfo,
  state: ResolutionState,
): Option.Option<string> =>
  resolvePackageJsonFieldWithTrace(
    info.contents.packageJsonContent,
    { field: "peerDependencies", expected: "object" },
    state,
  ).pipe(
    Option.map((peers) => {
      traceMessage(state, Messages.packageJsonHasPeerDependencies);
      const nodeModules = nodeModulesOf(info.packageDirectory);
      return pipe(
        Rec.keys(asRecord(peers)),
        Arr.map((peer) => peerVersion(peer, nodeModules, state)),
        Arr.join(""),
      );
    }),
    Option.filter((joined) => Str.isNonEmpty(joined)),
  );

/**
 * Returns the memoized peer dependency suffix of a package, or an empty string when it has none.
 */
const getPeerDependencies = (info: PackageJsonInfo, state: ResolutionState): string =>
  info.contents
    .peerDependencies(() => resolvePeerDependenciesWithTrace(info, state))
    .pipe(Option.getOrElse(() => ""));

/**
 * Builds the identity of a resolved file from its package's name, version, submodule path and
 * peers.
 */
const packageIdOf = (
  info: PackageJsonInfo,
  resolved: PathAndExtension,
  state: ResolutionState,
): Option.Option<PackageId> => {
  const { name, version } = info.contents.packageJsonContent;
  if (!Predicate.isString(name) || !Predicate.isString(version)) {
    return Option.none();
  }
  return Option.some({
    name,
    subModuleName: Str.slice(info.packageDirectory.length + SEPARATOR_LENGTH)(resolved.path),
    version,
    peerDependencies: getPeerDependencies(info, state),
  });
};

/**
 * Attaches the owning package's identity to a resolved file, as TypeScript records it for
 * deduplication.
 */
export const withPackageId = dual3(
  (
    info: Option.Option<PackageJsonInfo>,
    resolved: Option.Option<PathAndExtension>,
    state: ResolutionState,
  ): Option.Option<Resolved> =>
    resolved.pipe(
      Option.map((value): Resolved => ({
        path: value.path,
        extension: value.extension,
        resolvedUsingTsExtension: value.resolvedUsingTsExtension,
        packageId: info.pipe(
          Option.flatMap((packageInfo) => packageIdOf(packageInfo, value, state)),
        ),
        originalPath: Option.none(),
      })),
    ),
);

/**
 * Joins a package name with its submodule path when the resolved file is not at the package root.
 */
const qualifiedName = (packageId: PackageId): string => {
  if (packageId.subModuleName.length > EMPTY) {
    return `${packageId.name}/${packageId.subModuleName}`;
  }
  return packageId.name;
};

/** Formats a package identity as name, version and peers, matching TypeScript's string form. */
export const packageIdToString = (packageId: PackageId): string =>
  `${qualifiedName(packageId)}@${packageId.version}${packageId.peerDependencies}`;
