import { Option, Function as Fn } from "effect";

import { formatExtensions } from "./extensions.ts";
import { Messages, traceMessage } from "./messages.ts";
import { parseNodeModuleFromPath } from "./node-modules-paths.ts";
import { resolvePackageJsonInfo, withPackageId } from "./package-json.ts";
import { getDirectoryPath, hasTrailingDirectorySeparator } from "./paths.ts";
import type { ModuleLookup, Resolved, ResolutionState } from "./resolution-types.ts";
import { loadNodeModuleFromDirectory } from "./resolver-directory.ts";
import type { RelativeRequest } from "./resolver-directory.ts";
import { loadModuleFromFile } from "./resolver-files.ts";
import { normalizePathForCJSResolution } from "./resolver-state.ts";

/**
 * Argument count at which the relative loaders are called data-first, with the request before the
 * resolution state.
 * @hime5 vite-plus-adopt.resolver-relative.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Result of resolving a relative import, with whether the path runs through installed packages. */
export interface RelativeModule {
  readonly resolved: Option.Option<Resolved>;
  readonly insideNodeModules: boolean;
}

/**
 * Outcome of trying a candidate as a file, carrying whether later lookups should only record
 * failures.
 */
interface FileAttempt {
  readonly found: Option.Option<Resolved>;
  readonly onlyRecordFailures: boolean;
}

/** Tells whether a directory is absent, tracing it so later lookups skip the file system. */
export const directoryMissing: {
  (state: ResolutionState): (directory: string) => boolean;
  (directory: string, state: ResolutionState): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (directory: string, state: ResolutionState): boolean => {
  if (state.host.directoryExists(directory)) {
    return false;
  }
  traceMessage(state, Messages.directoryDoesNotExist, directory);
  return true;
});

/**
 * Loads a candidate as a file and attaches its package identity when asked to consult manifests.
 */
const loadAsFile = (request: RelativeRequest, state: ResolutionState): Option.Option<Resolved> =>
  loadModuleFromFile(request, state).pipe(
    Option.flatMap((resolved) => {
      const info = Option.liftPredicate(request.considerPackageJson, (consider) => consider).pipe(
        Option.flatMap(() => parseNodeModuleFromPath(resolved.path)),
        Option.flatMap((packageDirectory) =>
          resolvePackageJsonInfo(packageDirectory, false, state),
        ),
      );
      return withPackageId(info, Option.some(resolved), state);
    }),
  );

/** Tries a candidate as a file unless it ends with a slash, noting whether its directory exists. */
const fileAttempt = (request: RelativeRequest, state: ResolutionState): FileAttempt => {
  if (hasTrailingDirectorySeparator(request.candidate)) {
    return { found: Option.none(), onlyRecordFailures: request.onlyRecordFailures };
  }
  const onlyRecordFailures =
    request.onlyRecordFailures || directoryMissing(getDirectoryPath(request.candidate), state);
  return { found: loadAsFile({ ...request, onlyRecordFailures }, state), onlyRecordFailures };
};

/**
 * Resolves a relative candidate as a file and then as a directory, following Node's CommonJS rules.
 */
export const nodeLoadModuleByRelativeName: {
  (state: ResolutionState): (request: RelativeRequest) => Option.Option<Resolved>;
  (request: RelativeRequest, state: ResolutionState): Option.Option<Resolved>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: RelativeRequest, state: ResolutionState): Option.Option<Resolved> => {
    traceMessage(
      state,
      Messages.loadingAsFileOrFolder,
      request.candidate,
      formatExtensions(request.extensions),
    );
    const attempt = fileAttempt(request, state);
    if (Option.isSome(attempt.found)) {
      return attempt.found;
    }
    const onlyRecordFailures =
      attempt.onlyRecordFailures || directoryMissing(request.candidate, state);
    if (state.features.esmMode) {
      return Option.none();
    }
    return loadNodeModuleFromDirectory(
      { ...request, onlyRecordFailures, loadRelative: nodeLoadModuleByRelativeName },
      state,
    );
  },
);

/** Resolves a relative module name from an importing directory. */
export const loadRelativeModule: {
  (state: ResolutionState): (lookup: ModuleLookup) => RelativeModule;
  (lookup: ModuleLookup, state: ResolutionState): RelativeModule;
} = Fn.dual(DATA_FIRST_ARITY, (lookup: ModuleLookup, state: ResolutionState): RelativeModule => {
  const { path, parts } = normalizePathForCJSResolution(lookup.directory, lookup.moduleName);
  const resolved = nodeLoadModuleByRelativeName(
    {
      extensions: lookup.extensions,
      candidate: path,
      onlyRecordFailures: false,
      considerPackageJson: true,
    },
    state,
  );
  return { resolved, insideNodeModules: parts.includes("node_modules") };
});
