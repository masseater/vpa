import { Option, Function as Fn } from "effect";

import { extensionsOf } from "./extensions.ts";
import { pathContainsNodeModules } from "./node-modules-paths.ts";
import { mangleScopedPackageName } from "./package-names.ts";
import { combinePaths, getDirectoryPath, isExternalModuleNameRelative } from "./paths.ts";
import type { PackageId, Resolved, ResolutionState, ResolverHost } from "./resolution-types.ts";
import { loadNodeModuleFromDirectory } from "./resolver-directory.ts";
import { loadModuleFromNearestNodeModulesDirectory } from "./resolver-node-modules.ts";
import { loadRelativeModule, nodeLoadModuleByRelativeName } from "./resolver-relative.ts";
import { stateFor } from "./type-reference-state.ts";
import type { TypeReferenceRequest } from "./type-reference-state.ts";

/** @hime5 vite-plus-adopt.type-reference.data-first-arity Argument count that marks a call of a dual function as data first. */
const DATA_FIRST_ARITY = 2;

export interface ResolvedTypeReference {
  readonly resolvedFileName: string;
  readonly packageId: Option.Option<PackageId>;
  readonly isExternalLibraryImport: boolean;
}

/** @hime5 vite-plus-adopt.type-reference.type-root Folder searched first for `@types` packages when resolving type reference directives. */
const TYPE_ROOT = "/node_modules/@types";

/** @hime5 vite-plus-adopt.type-reference.declaration-extensions File extensions a type reference directive may resolve to, declaration files only. */
const DECLARATION = extensionsOf("Declaration");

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
