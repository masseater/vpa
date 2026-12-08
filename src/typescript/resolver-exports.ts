import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
  Function as Fn,
  Order,
} from "effect";

import { dual3 } from "#/dual.ts";

import { PRIORITY_KINDS, intersectExtensions, subtractExtensions } from "./extensions.ts";
import type { Extensions } from "./extensions.ts";
import { Messages, traceMessage } from "./messages.ts";
import { getPackageScopeForPath } from "./package-json.ts";
import { getNormalizedAbsolutePath, getPathComponents } from "./paths.ts";
import type {
  ModuleLookup,
  PackageJsonInfo,
  ResolutionState,
  SearchResult,
} from "./resolution-types.ts";
import { comparePatternKeys, expandedSubpath, hasOneAsterisk } from "./resolver-patterns.ts";
import { loadTarget, notFound } from "./resolver-target.ts";
import type { TargetContext } from "./resolver-target.ts";

/**
 * Argument count at which the dual resolvers in the exports resolver are called data-first rather
 * than curried.
 * @hime5 vite-plus-adopt.resolver-exports.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Comparison result meaning two pattern keys rank equally.
 * @hime5 vite-plus-adopt.resolver-exports.same-order
 */
const SAME_ORDER = 0;

/**
 * Sorts wildcard and trailing-slash keys of an exports or imports map so the most specific pattern
 * is tried first, as Node.js does.
 */
const patternKeyOrder: Order.Order<string> = (left, right) =>
  Order.Number(comparePatternKeys(left, right), SAME_ORDER);

/** An exports or imports map of a package.json, keyed by subpath or pattern. */
type LookupTable = Readonly<Record<string, unknown>>;

/** A package's exports or imports map together with the request being resolved against it. */
interface LookupSite {
  readonly lookupTable: LookupTable;
  readonly context: TargetContext;
}

/** The subpath asked of a package's exports map and the file extensions acceptable for it. */
export interface ExportsRequest {
  readonly extensions: Extensions;
  readonly subpath: string;
}

/**
 * Tries one pattern key against the requested name and loads its target with the matched part
 * substituted.
 */
const expandKey = (
  key: string,
  site: LookupSite,
  state: ResolutionState,
): Option.Option<SearchResult> =>
  expandedSubpath(key, site.context.moduleName, state).pipe(
    Option.map((expansion) =>
      loadTarget(
        site.lookupTable[key],
        { context: site.context, request: { ...expansion, key } },
        state,
      ),
    ),
  );

/**
 * Resolves a name against an exports or imports map, first as an exact key and then through the
 * pattern keys in priority order.
 */
const loadModuleFromImportsOrExports = (site: LookupSite, state: ResolutionState): SearchResult => {
  const { context, lookupTable } = site;
  const name = context.moduleName;
  if (!Str.endsWith("/")(name) && !Str.includes("*")(name) && Rec.has(lookupTable, name)) {
    return loadTarget(
      lookupTable[name],
      { context, request: { subpath: "", pattern: false, key: name } },
      state,
    );
  }
  const expandingKeys = pipe(
    Rec.keys(lookupTable),
    Arr.filter((key) => hasOneAsterisk(key) || Str.endsWith("/")(key)),
    (keys) => Arr.sort(keys, patternKeyOrder),
  );
  return Arr.findFirst(expandingKeys, (key) => expandKey(key, site, state)).pipe(Option.flatten);
};

/** Tells whether an exports object is a set of conditions rather than a map of subpaths. */
const noKeyStartsWithDot = (value: LookupTable): boolean =>
  !pipe(
    Rec.keys(value),
    Arr.some((key) => Str.startsWith(".")(key)),
  );

/**
 * Tells whether an exports object maps subpaths, which is required before resolving a subpath
 * through it.
 */
const allKeysStartWithDot = (value: LookupTable): boolean =>
  pipe(
    Rec.keys(value),
    Arr.every((key) => Str.startsWith(".")(key)),
  );

/** Tells whether the exports field names its target directly as a string or a fallback array. */
const isDirectExport = (exports: unknown): boolean =>
  Predicate.isString(exports) || Arr.isArray(exports);

/**
 * Picks the target for the package root out of an exports object, either the whole condition set or
 * its "." entry.
 */
const objectMainExport = (exports: LookupTable): Option.Option<unknown> => {
  if (noKeyStartsWithDot(exports)) {
    return Option.some(exports);
  }
  return Option.liftPredicate(exports["."], Predicate.isTruthy).pipe(
    Option.filter(() => Rec.has(exports, ".")),
  );
};

/** Picks the target that the package root resolves to from any form of the exports field. */
const mainExportOf = (exports: unknown): Option.Option<unknown> => {
  if (isDirectExport(exports)) {
    return Option.some(exports);
  }
  return Option.liftPredicate(exports, Predicate.isObject).pipe(Option.flatMap(objectMainExport));
};

/**
 * Records in the trace that the package does not export the requested subpath and reports nothing
 * found.
 */
const exportDoesNotExist = (context: TargetContext, state: ResolutionState): SearchResult => {
  traceMessage(
    state,
    Messages.exportSpecifierDoesNotExist,
    context.moduleName,
    context.scope.packageDirectory,
  );
  return notFound;
};

/**
 * Resolves a non-root subpath through the exports field, failing when the field does not map
 * subpaths.
 */
const loadSubpathExport = (
  exports: unknown,
  context: TargetContext,
  state: ResolutionState,
): SearchResult => {
  if (!Predicate.isObject(exports) || !allKeysStartWithDot(exports)) {
    return exportDoesNotExist(context, state);
  }
  return loadModuleFromImportsOrExports({ lookupTable: exports, context }, state).pipe(
    Option.orElse(() => exportDoesNotExist(context, state)),
  );
};

/**
 * Resolves a subpath of a package through its package.json exports field, tracing why a lookup
 * fails.
 */
export const loadModuleFromExports = dual3(
  (
    scope: PackageJsonInfo,
    { extensions, subpath }: ExportsRequest,
    state: ResolutionState,
  ): SearchResult => {
    const { exports } = scope.contents.packageJsonContent;
    if (!Predicate.isTruthy(exports)) {
      return Option.none();
    }
    const context: TargetContext = { extensions, moduleName: subpath, scope, isImports: false };
    if (subpath !== ".") {
      return loadSubpathExport(exports, context, state);
    }
    return mainExportOf(exports).pipe(
      Option.match({
        onNone: () => exportDoesNotExist(context, state),
        onSome: (mainExport) =>
          loadTarget(
            mainExport,
            { context, request: { subpath: "", pattern: false, key: "." } },
            state,
          ),
      }),
    );
  },
);

/** Treats an imports field as a map, falling back to an empty one when it is not an object. */
const asLookupTable = (value: unknown): LookupTable =>
  Option.liftPredicate(value, Predicate.isObject).pipe(Option.getOrElse(() => ({})));

/**
 * Records in the trace that the package's imports map has no entry for the specifier and reports
 * nothing found.
 */
const reportMissingImport = (context: TargetContext, state: ResolutionState): SearchResult => {
  traceMessage(
    state,
    Messages.importSpecifierDoesNotExist,
    context.moduleName,
    context.scope.packageDirectory,
  );
  return notFound;
};

/**
 * Resolves a hash specifier through the imports field of its package scope, tracing a missing field
 * or entry.
 */
const resolveImportsWithTrace = (
  lookup: ModuleLookup,
  scope: PackageJsonInfo,
  state: ResolutionState,
): SearchResult => {
  const { imports } = scope.contents.packageJsonContent;
  if (!Predicate.isTruthy(imports)) {
    traceMessage(state, Messages.packageJsonNoImports, scope.packageDirectory);
    return notFound;
  }
  const context: TargetContext = {
    extensions: lookup.extensions,
    moduleName: lookup.moduleName,
    scope,
    isImports: true,
  };
  return loadModuleFromImportsOrExports(
    { lookupTable: asLookupTable(imports), context },
    state,
  ).pipe(Option.orElse(() => reportMissingImport(context, state)));
};

/**
 * Records in the trace that no package.json encloses the importing directory and reports nothing
 * found.
 */
const reportMissingScope = (directoryPath: string, state: ResolutionState): SearchResult => {
  traceMessage(state, Messages.directoryHasNoPackageScope, directoryPath);
  return notFound;
};

/**
 * Resolves a hash specifier through the imports of the enclosing package, rejecting the bare and
 * slash forms Node.js forbids.
 */
export const resolvePackageImportWithTrace: {
  (state: ResolutionState): (lookup: ModuleLookup) => SearchResult;
  (lookup: ModuleLookup, state: ResolutionState): SearchResult;
} = Fn.dual(DATA_FIRST_ARITY, (lookup: ModuleLookup, state: ResolutionState): SearchResult => {
  const { moduleName } = lookup;
  if (moduleName === "#" || Str.startsWith("#/")(moduleName)) {
    traceMessage(state, Messages.invalidImportSpecifier, moduleName);
    return notFound;
  }
  const directoryPath = getNormalizedAbsolutePath(lookup.directory, "/");
  return getPackageScopeForPath(directoryPath, state).pipe(
    Option.match({
      onNone: () => reportMissingScope(directoryPath, state),
      onSome: (scope) => resolveImportsWithTrace(lookup, scope, state),
    }),
  );
});

/**
 * Turns a specifier that begins with the package's own name into the exports subpath it refers to.
 */
const selfNameSubpath = (moduleName: string, packageName: string): Option.Option<string> => {
  const parts = getPathComponents(moduleName);
  const nameParts = getPathComponents(packageName);
  if (
    !pipe(
      nameParts,
      Arr.every((part, index) => parts[index] === part),
    )
  ) {
    return Option.none();
  }
  const trailing = parts.slice(nameParts.length);
  if (Arr.isReadonlyArrayNonEmpty(trailing)) {
    return Option.some(`./${pipe(trailing, Arr.join("/"))}`);
  }
  return Option.some(".");
};

/**
 * Resolves a subpath through the package's own exports, trying TypeScript and declaration
 * extensions before the rest.
 */
const loadFromOwnExports = (
  scope: PackageJsonInfo,
  { extensions, subpath }: ExportsRequest,
  state: ResolutionState,
): SearchResult =>
  loadModuleFromExports(
    scope,
    { extensions: intersectExtensions(extensions, PRIORITY_KINDS), subpath },
    state,
  ).pipe(
    Option.orElse(() =>
      loadModuleFromExports(
        scope,
        { extensions: subtractExtensions(extensions, PRIORITY_KINDS), subpath },
        state,
      ),
    ),
  );

/** Resolves a package importing itself by name through its own exports field, as Node.js allows. */
export const loadModuleFromSelfNameReference: {
  (state: ResolutionState): (lookup: ModuleLookup) => SearchResult;
  (lookup: ModuleLookup, state: ResolutionState): SearchResult;
} = Fn.dual(DATA_FIRST_ARITY, (lookup: ModuleLookup, state: ResolutionState): SearchResult =>
  getPackageScopeForPath(getNormalizedAbsolutePath(lookup.directory, "/"), state).pipe(
    Option.filter((scope) => Predicate.isTruthy(scope.contents.packageJsonContent["exports"])),
    Option.flatMap((scope) =>
      Option.liftPredicate(scope.contents.packageJsonContent["name"], Predicate.isString).pipe(
        Option.flatMap((name) => selfNameSubpath(lookup.moduleName, name)),
        Option.flatMap((subpath) =>
          loadFromOwnExports(scope, { extensions: lookup.extensions, subpath }, state),
        ),
      ),
    ),
  ),
);
