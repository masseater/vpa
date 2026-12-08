import { Option, Function as Fn } from "effect";

import { EXTENSION_KIND, extensionsOf } from "./extensions.ts";
import type { Extensions } from "./extensions.ts";
import { Messages, traceMessage } from "./messages.ts";
import { readPackageJsonMainField, readPackageJsonTypesFields } from "./package-json-fields.ts";
import { resolvePackageJsonInfo, withPackageId } from "./package-json.ts";
import { tryLoadModuleUsingPaths } from "./paths-mapping.ts";
import type { Loader } from "./paths-mapping.ts";
import {
  combinePaths,
  containsPath,
  getDirectoryPath,
  getRelativePathFromDirectory,
} from "./paths.ts";
import type {
  CandidateRequest,
  PackageJsonContent,
  PackageJsonInfo,
  PathAndExtension,
  Resolved,
  ResolutionState,
  VersionPaths,
} from "./resolution-types.ts";
import { loadFileNameFromPackageJsonField, loadModuleFromFile } from "./resolver-files.ts";
import { RESOLUTION_VERSION, getVersionPaths } from "./types-versions.ts";

/**
 * Argument count at which the directory loaders are called data-first, with the request before the
 * resolution state.
 * @hime5 vite-plus-adopt.resolver-directory.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Candidate path to resolve, with whether the owning package's manifest should be consulted. */
export interface RelativeRequest extends CandidateRequest {
  readonly considerPackageJson: boolean;
}

/**
 * Function that resolves a relative request, passed in to break the cycle between file and
 * directory loading.
 */
export type RelativeLoader = (
  request: RelativeRequest,
  state: ResolutionState,
) => Option.Option<Resolved>;

/** Parsed manifest and typesVersions paths of a directory being loaded as a package. */
export interface PackageDirectoryContents {
  readonly jsonContent: Option.Option<PackageJsonContent>;
  readonly versionPaths: Option.Option<VersionPaths>;
}

/** Request to load a directory as a module, carrying the relative loader for its entry file. */
export interface DirectoryLoadRequest extends RelativeRequest {
  readonly loadRelative: RelativeLoader;
}

/** Directory load request with the manifest already read. */
export interface DirectoryWorkerRequest extends CandidateRequest, PackageDirectoryContents {
  readonly loadRelative: RelativeLoader;
}

/**
 * How a package directory's entry is found: the file its manifest names, the loader for it and
 * which lookups only record failures.
 */
interface PackageEntry {
  readonly packageFile: Option.Option<string>;
  readonly loader: Loader;
  readonly onlyRecordFailuresForPackageFile: boolean;
  readonly onlyRecordFailuresForIndex: boolean;
}

/**
 * Number of extension kinds when a lookup asks for declaration files alone.
 * @hime5 vite-plus-adopt.resolver-directory.declaration-only-size
 */
const DECLARATION_ONLY_SIZE = 1;

/**
 * File name without extension tried when a directory has no usable manifest entry.
 * @hime5 vite-plus-adopt.resolver-directory.index-file-name
 */
const INDEX = "index";

/**
 * Widens a declaration-only lookup to TypeScript sources too, as TypeScript does for manifest entry
 * fields.
 */
const expandDeclarationOnly = (extensions: Extensions): Extensions => {
  if (extensions.length === DECLARATION_ONLY_SIZE && extensions.includes("Declaration")) {
    return extensionsOf(EXTENSION_KIND.TypeScript, "Declaration");
  }
  return extensions;
};

/**
 * Marks the resolution state as following a manifest field, keeping ESM mode only for module-type
 * packages.
 */
const packageFieldState = (
  state: ResolutionState,
  jsonContent: Option.Option<PackageJsonContent>,
): ResolutionState => ({
  ...state,
  candidateIsFromPackageJsonField: true,
  features: {
    ...state.features,
    esmMode:
      state.features.esmMode &&
      Option.exists(jsonContent, (content) => content["type"] === "module"),
  },
});

/** Loads the file a manifest field points at, falling back to resolving it as a relative path. */
const packageFieldLoader =
  (jsonContent: Option.Option<PackageJsonContent>, loadRelative: RelativeLoader): Loader =>
  (request, state) =>
    loadFileNameFromPackageJsonField(request, state).pipe(
      Option.orElse(() =>
        loadRelative(
          {
            ...request,
            extensions: expandDeclarationOnly(request.extensions),
            considerPackageJson: false,
          },
          packageFieldState(state, jsonContent),
        ).pipe(
          Option.map(({ path, extension, resolvedUsingTsExtension }): PathAndExtension => ({
            path,
            extension,
            resolvedUsingTsExtension,
          })),
        ),
      ),
    );

/**
 * Reads the entry path a manifest declares, preferring types fields when declarations are wanted.
 */
const readPackageFile = (
  request: CandidateRequest,
  jsonContent: Option.Option<PackageJsonContent>,
  state: ResolutionState,
): Option.Option<string> =>
  jsonContent.pipe(
    Option.flatMap((content) =>
      Option.liftPredicate(request.extensions, (value) => value.includes("Declaration")).pipe(
        Option.flatMap(() => readPackageJsonTypesFields(content, request.candidate, state)),
        Option.orElse(() => readPackageJsonMainField(content, request.candidate, state)),
      ),
    ),
  );

/** Remaps a package entry through the matching typesVersions paths. */
const tryVersionPaths = (
  context: Readonly<{
    extensions: Extensions;
    candidate: string;
    packageFile: Option.Option<string>;
    versionPaths: VersionPaths;
    loader: Loader;
    onlyRecordFailures: boolean;
  }>,
  state: ResolutionState,
): Option.Option<Option.Option<PathAndExtension>> => {
  const moduleName = getRelativePathFromDirectory(
    context.candidate,
    Option.getOrElse(context.packageFile, () => combinePaths(context.candidate, INDEX)),
  );
  traceMessage(
    state,
    Messages.packageJsonTypesVersionsMatch,
    context.versionPaths.version,
    RESOLUTION_VERSION,
    moduleName,
  );
  return tryLoadModuleUsingPaths(
    {
      extensions: context.extensions,
      moduleName,
      baseDirectory: context.candidate,
      paths: context.versionPaths.paths,
      loader: context.loader,
      onlyRecordFailures: context.onlyRecordFailures,
      fromFile: (file) => file,
    },
    state,
  );
};

/**
 * Works out a package directory's declared entry, its loader and which lookups only record
 * failures.
 */
const packageEntryOf = (request: DirectoryWorkerRequest, state: ResolutionState): PackageEntry => {
  const packageFile = readPackageFile(request, request.jsonContent, state);
  return {
    packageFile,
    loader: packageFieldLoader(request.jsonContent, request.loadRelative),
    onlyRecordFailuresForPackageFile: Option.exists(
      packageFile,
      (file) => !state.host.directoryExists(getDirectoryPath(file)),
    ),
    onlyRecordFailuresForIndex:
      request.onlyRecordFailures || !state.host.directoryExists(request.candidate),
  };
};

/**
 * Resolves a package entry through typesVersions when the declared entry lies inside the package.
 */
const fromVersionPaths = (
  request: DirectoryWorkerRequest,
  entry: PackageEntry,
  state: ResolutionState,
): Option.Option<Option.Option<PathAndExtension>> =>
  request.versionPaths.pipe(
    Option.filter(() =>
      Option.match(entry.packageFile, {
        onNone: () => true,
        onSome: (file) => containsPath(request.candidate, file),
      }),
    ),
    Option.flatMap((paths) =>
      tryVersionPaths(
        {
          extensions: request.extensions,
          candidate: request.candidate,
          packageFile: entry.packageFile,
          versionPaths: paths,
          loader: entry.loader,
          onlyRecordFailures:
            entry.onlyRecordFailuresForPackageFile || entry.onlyRecordFailuresForIndex,
        },
        state,
      ),
    ),
  );

/** Falls back to the index file of a directory, which ESM resolution does not allow. */
const fromIndexFile = (
  request: DirectoryWorkerRequest,
  entry: PackageEntry,
  state: ResolutionState,
): Option.Option<PathAndExtension> => {
  if (state.features.esmMode) {
    return Option.none();
  }
  return loadModuleFromFile(
    {
      extensions: request.extensions,
      candidate: combinePaths(request.candidate, INDEX),
      onlyRecordFailures: entry.onlyRecordFailuresForIndex,
    },
    state,
  );
};

/** Loads the manifest's declared entry, falling back to the directory's index file. */
const fromPackageFileOrIndex = (
  request: DirectoryWorkerRequest,
  entry: PackageEntry,
  state: ResolutionState,
): Option.Option<PathAndExtension> =>
  entry.packageFile.pipe(
    Option.flatMap((file) =>
      entry.loader(
        {
          extensions: request.extensions,
          candidate: file,
          onlyRecordFailures: entry.onlyRecordFailuresForPackageFile,
        },
        state,
      ),
    ),
    Option.orElse(() => fromIndexFile(request, entry, state)),
  );

/** Resolves a directory to its entry file from an already-read manifest. */
export const loadNodeModuleFromDirectoryWorker: {
  (state: ResolutionState): (request: DirectoryWorkerRequest) => Option.Option<PathAndExtension>;
  (request: DirectoryWorkerRequest, state: ResolutionState): Option.Option<PathAndExtension>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: DirectoryWorkerRequest, state: ResolutionState): Option.Option<PathAndExtension> => {
    const entry = packageEntryOf(request, state);
    return fromVersionPaths(request, entry, state).pipe(
      Option.getOrElse(() => fromPackageFileOrIndex(request, entry, state)),
    );
  },
);

/** Resolves a directory as a module through its manifest and attaches the package identity. */
export const loadNodeModuleFromDirectory: {
  (state: ResolutionState): (request: DirectoryLoadRequest) => Option.Option<Resolved>;
  (request: DirectoryLoadRequest, state: ResolutionState): Option.Option<Resolved>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: DirectoryLoadRequest, state: ResolutionState): Option.Option<Resolved> => {
    const info = Option.liftPredicate(request.considerPackageJson, (consider) => consider).pipe(
      Option.flatMap(() =>
        resolvePackageJsonInfo(request.candidate, request.onlyRecordFailures, state),
      ),
    );
    const versionPaths = info.pipe(
      Option.flatMap((packageInfo) => getVersionPaths(packageInfo, state)),
    );
    const jsonContent = info.pipe(
      Option.map((packageInfo: PackageJsonInfo) => packageInfo.contents.packageJsonContent),
    );
    const found = loadNodeModuleFromDirectoryWorker(
      { ...request, jsonContent, versionPaths },
      state,
    );
    return withPackageId(info, found, state);
  },
);
