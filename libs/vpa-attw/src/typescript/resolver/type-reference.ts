import { Option, Function as Fn } from "effect";

import { mangleScopedPackageName } from "#/typescript/package-json/index.ts";
import {
  combinePaths,
  getDirectoryPath,
  isExternalModuleNameRelative,
  pathContainsNodeModules,
} from "#/typescript/paths/index.ts";
import { EXTENSION_KIND, extensionsOf } from "#/typescript/resolution/index.ts";
import type {
  PackageId,
  ResolutionState,
  Resolved,
  ResolverHost,
} from "#/typescript/resolution/index.ts";

import { loadNodeModuleFromDirectory } from "./resolver-directory.ts";
import { loadModuleFromNearestNodeModulesDirectory } from "./resolver-node-modules.ts";
import { loadRelativeModule, nodeLoadModuleByRelativeName } from "./resolver-relative.ts";
import { stateFor } from "./type-reference-state.ts";
import type { TypeReferenceRequest } from "./type-reference-state.ts";

/** @hime5 vpa-attw.type-reference.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa-attw.type-reference.resolved-type-reference */
export interface ResolvedTypeReference {
  readonly resolvedFileName: string;
  readonly packageId: Option.Option<PackageId>;
  readonly isExternalLibraryImport: boolean;
}

/** @hime5 vpa-attw.type-reference.type-root */
const TYPE_ROOT = "/node_modules/@types";

/** @hime5 vpa-attw.type-reference.declaration-extensions */
const DECLARATION = extensionsOf(EXTENSION_KIND.Declaration);

const primaryLookup = (
  request: TypeReferenceRequest,
  state: ResolutionState,
): Option.Option<Resolved> => {
  const candidate = combinePaths(TYPE_ROOT, mangleScopedPackageName(request.name));
  const directoryExists = state.host.directoryExists(TYPE_ROOT);
  return loadNodeModuleFromDirectory(
    {
      extensions: DECLARATION,
      candidate,
      onlyRecordFailures: !directoryExists,
      considerPackageJson: true,
      loadRelative: nodeLoadModuleByRelativeName,
    },
    state,
  );
};

const secondaryLookup = (
  request: TypeReferenceRequest,
  state: ResolutionState,
): Option.Option<Resolved> => {
  const directory = getDirectoryPath(request.containingFile);
  if (!isExternalModuleNameRelative(request.name)) {
    return Option.flatten(
      loadModuleFromNearestNodeModulesDirectory(
        { extensions: DECLARATION, moduleName: request.name, directory, typesScopeOnly: false },
        state,
      ),
    );
  }
  return loadRelativeModule({ extensions: DECLARATION, moduleName: request.name, directory }, state)
    .resolved;
};

export const resolveTypeReferenceDirective: {
  (host: ResolverHost): (request: TypeReferenceRequest) => Option.Option<ResolvedTypeReference>;
  (request: TypeReferenceRequest, host: ResolverHost): Option.Option<ResolvedTypeReference>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: TypeReferenceRequest, host: ResolverHost): Option.Option<ResolvedTypeReference> => {
    const state = stateFor(request, host);
    return primaryLookup(request, state).pipe(
      Option.orElse(() => secondaryLookup(request, state)),
      Option.map((resolved) => ({
        resolvedFileName: resolved.path,
        packageId: resolved.packageId,
        isExternalLibraryImport: pathContainsNodeModules(resolved.path),
      })),
    );
  },
);
