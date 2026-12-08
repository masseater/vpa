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

/** @hime5 vite-plus-adopt.package-json.data-first-arity Argument count at which the dual package scope lookup is called data-first, with the directory before the resolution state. */
const DATA_FIRST_ARITY = 2;

interface PackageJsonLocation {
  readonly packageDirectory: string;
  readonly packageJsonPath: string;
}

/** @hime5 vite-plus-adopt.package-json.manifest-file-name File name of the manifest looked for in each package directory. */
const PACKAGE_JSON = "package.json";

/** @hime5 vite-plus-adopt.package-json.node-modules-segment Directory segment that marks where installed packages live, used to find the folder peer dependencies resolve from. */
const NODE_MODULES = "node_modules";

/** @hime5 vite-plus-adopt.package-json.separator-length Width of the slash between a package directory and the path of a file inside it, skipped when deriving the submodule name. */
const SEPARATOR_LENGTH = 1;

/** @hime5 vite-plus-adopt.package-json.empty Zero length, used to test for a missing submodule name and to slice from the start of a path. */
const EMPTY = 0;

/** @hime5 vite-plus-adopt.package-json.byte-order-mark Leading UTF-8 byte order mark stripped from a manifest before parsing it as JSON. */
const BYTE_ORDER_MARK = /^\uFEFF/u;

const memo = <Value>(): ((compute: () => Option.Option<Value>) => Option.Option<Value>) => {
  const cell = MutableRef.make(Option.none<Option.Option<Value>>());
  return (compute) => {
    const value = MutableRef.get(cell).pipe(Option.getOrElse(compute));
    MutableRef.set(cell, Option.some(value));
    return value;
  };
};

const createContents = (packageJsonContent: PackageJsonContent): PackageJsonContents => ({
  packageJsonContent,
  versionPaths: memo(),
  peerDependencies: memo(),
});

export const createPackageJsonCache = (): PackageJsonCache => {
  const entries = new Map<string, PackageJsonCacheEntry>();
  return {
    get: (packageJsonPath) => Option.fromNullishOr(entries.get(toPath(packageJsonPath))),
    set: (packageJsonPath, entry): void => {
      entries.set(toPath(packageJsonPath), entry);
    },
  };
};

const parseText = (text: string): Option.Option<unknown> =>
  parseJson(Str.replace(BYTE_ORDER_MARK, "")(text));

const readJson = (path: string, state: ResolutionState): PackageJsonContent =>
  state.host.readFile(path).pipe(
    Option.flatMap((text) => parseText(text)),
    Option.map((value) => asRecord(value)),
    Option.getOrElse(() => ({})),
  );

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

const remember = (
  state: ResolutionState,
  packageJsonPath: string,
  entry: PackageJsonCacheEntry,
): void => {
  for (const cache of Option.toArray(state.packageJsonCache)) {
    cache.set(packageJsonPath, entry);
  }
};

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

const nodeModulesOf = (packageDirectory: string): string => {
  const end = Option.match(Str.lastIndexOf(NODE_MODULES)(packageDirectory), {
    onNone: () => packageDirectory.length,
    onSome: (index) => index + NODE_MODULES.length,
  });
  return `${Str.slice(EMPTY, end)(packageDirectory)}/`;
};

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

const getPeerDependencies = (info: PackageJsonInfo, state: ResolutionState): string =>
  info.contents
    .peerDependencies(() => resolvePeerDependenciesWithTrace(info, state))
    .pipe(Option.getOrElse(() => ""));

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

const qualifiedName = (packageId: PackageId): string => {
  if (packageId.subModuleName.length > EMPTY) {
    return `${packageId.name}/${packageId.subModuleName}`;
  }
  return packageId.name;
};

export const packageIdToString = (packageId: PackageId): string =>
  `${qualifiedName(packageId)}@${packageId.version}${packageId.peerDependencies}`;
