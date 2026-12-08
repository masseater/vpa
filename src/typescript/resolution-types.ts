import type { Option } from "effect";
import type { PackageId as TsPackageId } from "tsrs/sync";

import type { Extensions } from "./extensions.ts";

/** Module resolution strategies of TypeScript that the resolver reimplements. */
export type ResolutionKind = "Node10" | "Node16" | "Bundler";

/** Module formats a compiled file can be emitted as, which decide how its imports are resolved. */
export type EmitModuleKind = "CommonJS" | "ESNext" | "Node16";

/** Whether an import is resolved as a CommonJS require or as an ECMAScript import. */
export type ResolutionMode = Exclude<EmitModuleKind, "Node16">;

/**
 * Package.json and ESM capabilities that the current resolution strategy enables, such as imports,
 * exports and self-name lookups.
 */
export interface Features {
  readonly imports: boolean;
  readonly selfName: boolean;
  readonly exports: boolean;
  readonly patternTrailers: boolean;
  readonly esmMode: boolean;
}

/** File system access the resolver uses to probe for files and folders and read package.json. */
export interface ResolverHost {
  readonly fileExists: (path: string) => boolean;
  readonly directoryExists: (path: string) => boolean;
  readonly readFile: (path: string) => Option.Option<string>;
}

/** Compiler options that change how modules are resolved. */
export interface ResolverOptions {
  readonly moduleResolution: ResolutionKind;
  readonly noDtsResolution: boolean;
}

/** Name, subpath and version of the package that a resolved file belongs to. */
export type PackageId = Readonly<TsPackageId>;

/**
 * A path to probe for a module file, with the extension kinds allowed and whether only failures
 * should be recorded.
 */
export interface CandidateRequest {
  readonly extensions: Extensions;
  readonly candidate: string;
  readonly onlyRecordFailures: boolean;
}

/** A module name to look up from a folder, with the extension kinds allowed. */
export interface ModuleLookup {
  readonly extensions: Extensions;
  readonly moduleName: string;
  readonly directory: string;
}

/**
 * A file found by the resolver, with its extension and whether the import named a TypeScript
 * extension.
 */
export interface PathAndExtension {
  readonly path: string;
  readonly extension: string;
  readonly resolvedUsingTsExtension: boolean;
}

/** A found file together with its package and the path it had before symlinks were followed. */
export interface Resolved extends PathAndExtension {
  readonly packageId: Option.Option<PackageId>;
  readonly originalPath: Option.Option<string>;
}

/** The final answer of module resolution in the shape the compiler consumes. */
export interface ResolvedModule {
  readonly resolvedFileName: string;
  readonly originalPath: Option.Option<string>;
  readonly extension: string;
  readonly isExternalLibraryImport: boolean;
  readonly packageId: Option.Option<PackageId>;
  readonly resolvedUsingTsExtension: boolean;
}

/**
 * Outcome of resolving one module name, with the module found if any and an alternate result for
 * diagnostics.
 */
export interface ResolutionResult {
  readonly resolvedModule: Option.Option<ResolvedModule>;
  readonly alternateResult: Option.Option<string>;
}

/** Raw fields of a package.json as parsed. */
export type PackageJsonContent = Readonly<Record<string, unknown>>;

/** The typesVersions mapping chosen for the running TypeScript version. */
export interface VersionPaths {
  readonly version: string;
  readonly paths: Readonly<Record<string, unknown>>;
}

/**
 * A parsed package.json with lazily computed and memoized typesVersions paths and peer dependency
 * text.
 */
export interface PackageJsonContents {
  readonly packageJsonContent: PackageJsonContent;
  readonly versionPaths: (
    compute: () => Option.Option<VersionPaths>,
  ) => Option.Option<VersionPaths>;
  readonly peerDependencies: (compute: () => Option.Option<string>) => Option.Option<string>;
}

/** A package.json that was found, with the folder of its package. */
export interface PackageJsonInfo {
  readonly packageDirectory: string;
  readonly contents: PackageJsonContents;
}

/** A folder where no package.json was found, remembering whether the folder itself exists. */
export interface MissingPackageJson {
  readonly packageDirectory: string;
  readonly directoryExists: boolean;
}

/** Cached result of looking for a package.json in a folder: either found or missing. */
export type PackageJsonCacheEntry =
  | { readonly kind: "found"; readonly info: PackageJsonInfo }
  | { readonly kind: "missing"; readonly missing: MissingPackageJson };

/** Memo of package.json lookups by path, so a folder is read once per resolution session. */
export interface PackageJsonCache {
  readonly get: (packageJsonPath: string) => Option.Option<PackageJsonCacheEntry>;
  readonly set: (packageJsonPath: string, entry: PackageJsonCacheEntry) => void;
}

/**
 * Identifies one cached resolution by module name, resolution mode and the folder it was asked
 * from.
 */
export interface ResolutionCacheKey {
  readonly name: string;
  readonly mode: Option.Option<ResolutionMode>;
  readonly directory: string;
}

/**
 * Memo of resolution results per folder and for non-relative names, shared across lookups like
 * TypeScript's own cache.
 */
export interface ModuleResolutionCache {
  readonly packageJson: PackageJsonCache;
  readonly getFromDirectory: (key: ResolutionCacheKey) => Option.Option<ResolutionResult>;
  readonly setForDirectory: (key: ResolutionCacheKey, result: ResolutionResult) => void;
  readonly getFromNonRelative: (key: ResolutionCacheKey) => Option.Option<ResolutionResult>;
  readonly setForNonRelative: (key: ResolutionCacheKey, result: ResolutionResult) => void;
}

/**
 * Mutable flags a single resolution records about itself, such as whether a package folder was
 * reached or a cached result was used.
 */
export interface Outcome {
  readonly markResolvedPackageDirectory: () => void;
  readonly resolvedPackageDirectory: () => boolean;
  readonly rememberResultFromCache: (result: ResolutionResult) => void;
  readonly resultFromCache: () => Option.Option<ResolutionResult>;
}

/**
 * A further module lookup started from inside a resolution, such as resolving a package's types.
 */
export interface NestedResolution {
  readonly moduleName: string;
  readonly containingDirectory: string;
  readonly extensions: Extensions;
}

/** Receives each line of the resolution trace, matching TypeScript's traceResolution output. */
export type TraceSink = (message: string) => void;

/**
 * Everything a single module resolution carries through its steps: host, options, caches, enabled
 * features, export conditions and trace.
 */
export interface ResolutionState {
  readonly host: ResolverHost;
  readonly trace: Option.Option<TraceSink>;
  readonly options: ResolverOptions;
  readonly cache: Option.Option<ModuleResolutionCache>;
  readonly packageJsonCache: Option.Option<PackageJsonCache>;
  readonly features: Features;
  readonly conditions: readonly string[];
  readonly candidateIsFromPackageJsonField: boolean;
  readonly outcome: Outcome;
  readonly resolveNested: (state: ResolutionState, request: NestedResolution) => ResolutionResult;
}

/**
 * Result of a search step: none means keep searching, while a value ends the search with a found or
 * definitely missing module.
 */
export type SearchResult = Option.Option<Option.Option<Resolved>>;
