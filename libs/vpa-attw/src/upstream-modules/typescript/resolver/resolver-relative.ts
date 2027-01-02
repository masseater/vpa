import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { Option } from "effect";

import { dual2 } from "#/upstream-modules/typescript/dual.ts";
import {
  resolvePackageJsonInfo,
  withPackageId,
} from "#/upstream-modules/typescript/package-json/index.ts";
import {
  getDirectoryPath,
  hasTrailingDirectorySeparator,
  parseNodeModuleFromPath,
} from "#/upstream-modules/typescript/paths/index.ts";
import {
  Messages,
  formatExtensions,
  traceMessage,
} from "#/upstream-modules/typescript/resolution/index.ts";
import type {
  ModuleLookup,
  ResolutionState,
  Resolved,
} from "#/upstream-modules/typescript/resolution/index.ts";

import { normalizePathForCJSResolution } from "./cjs-path.ts";
import { loadNodeModuleFromDirectory } from "./resolver-directory.ts";
import type { RelativeRequest } from "./resolver-directory.ts";
import { loadModuleFromFile } from "./resolver-files.ts";

/** @hime5 vpa-attw.resolver-relative.relative-module */
export interface RelativeModule {
  readonly resolved: Option.Option<Resolved>;
  readonly insideNodeModules: boolean;
}

/** @hime5 vpa-attw.resolver-relative.file-attempt */
interface FileAttempt {
  readonly found: Option.Option<Resolved>;
  readonly onlyRecordFailures: boolean;
}

export const directoryMissing = dual2((directory: string, state: ResolutionState): boolean => {
  if (state.host.directoryExists(directory)) {
    return false;
  }
  traceMessage(state, Messages.directoryDoesNotExist, directory);
  return true;
});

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

const fileAttempt = (request: RelativeRequest, state: ResolutionState): FileAttempt => {
  if (hasTrailingDirectorySeparator(request.candidate)) {
    return { found: Option.none(), onlyRecordFailures: request.onlyRecordFailures };
  }
  const onlyRecordFailures =
    request.onlyRecordFailures || directoryMissing(getDirectoryPath(request.candidate), state);
  return { found: loadAsFile({ ...request, onlyRecordFailures }, state), onlyRecordFailures };
};

export const nodeLoadModuleByRelativeName = dual2(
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

export const loadRelativeModule = dual2(
  (lookup: ModuleLookup, state: ResolutionState): RelativeModule => {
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
    return { resolved, insideNodeModules: parts.includes(NODE_MODULES_DIRECTORY) };
  },
);
