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

/**
 * Argument count that marks a call of a dual function as data first.
 * @hime5 vite-plus-adopt.type-reference.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Outcome of resolving a /// <reference types> directive: the file found, its package and whether
 * it is a library.
 */
export interface ResolvedTypeReference {
  readonly resolvedFileName: string;
  readonly packageId: Option.Option<PackageId>;
  readonly isExternalLibraryImport: boolean;
}

/**
 * Folder searched first for @types packages when resolving type reference directives.
 * @hime5 vite-plus-adopt.type-reference.type-root
 */
const TYPE_ROOT = "/node_modules/@types";

/**
 * File extensions a type reference directive may resolve to, declaration files only.
 * @hime5 vite-plus-adopt.type-reference.declaration-extensions
 */
const DECLARATION = extensionsOf("Declaration");

/** Looks for the referenced package under the @types root. */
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

/**
 * Falls back to node_modules lookup from the referencing file, or a relative path for relative
 * names.
 */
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

/**
 * Resolves a types reference directive the way the TypeScript compiler does, trying the type root
 * first.
 */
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
