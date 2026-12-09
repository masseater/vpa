import type { Option } from "effect";
import type { PackageId as TsPackageId } from "tsrs/sync";

import type { Extensions } from "./extensions.ts";

/** @hime5 vite-plus-adopt.resolution-types.resolution-kind */
export type ResolutionKind = "Node10" | "Node16" | "Bundler";

/** @hime5 vite-plus-adopt.resolution-types.emit-module-kind-by-name */
export const EMIT_MODULE_KIND = {
  CommonJS: "CommonJS",
  ESNext: "ESNext",
  Node16: "Node16",
} as const;

export type EmitModuleKind = (typeof EMIT_MODULE_KIND)[keyof typeof EMIT_MODULE_KIND];

export type ResolutionMode = Exclude<EmitModuleKind, "Node16">;

/** @hime5 vite-plus-adopt.resolution-types.features */
export interface Features {
  readonly imports: boolean;
  readonly selfName: boolean;
  readonly exports: boolean;
  readonly patternTrailers: boolean;
  readonly esmMode: boolean;
}

/** @hime5 vite-plus-adopt.resolution-types.resolver-host */
export interface ResolverHost {
  readonly fileExists: (path: string) => boolean;
  readonly directoryExists: (path: string) => boolean;
  readonly readFile: (path: string) => Option.Option<string>;
}

/** @hime5 vite-plus-adopt.resolution-types.resolver-options */
export interface ResolverOptions {
  readonly moduleResolution: ResolutionKind;
  readonly noDtsResolution: boolean;
}

export type PackageId = Readonly<TsPackageId>;

/** @hime5 vite-plus-adopt.resolution-types.candidate-request */
export interface CandidateRequest {
  readonly extensions: Extensions;
  readonly candidate: string;
  readonly onlyRecordFailures: boolean;
}

/** @hime5 vite-plus-adopt.resolution-types.module-lookup */
export interface ModuleLookup {
  readonly extensions: Extensions;
  readonly moduleName: string;
  readonly directory: string;
}

/** @hime5 vite-plus-adopt.resolution-types.path-and-extension */
export interface PathAndExtension {
  readonly path: string;
  readonly extension: string;
  readonly resolvedUsingTsExtension: boolean;
}

/** @hime5 vite-plus-adopt.resolution-types.resolved */
export interface Resolved extends PathAndExtension {
  readonly packageId: Option.Option<PackageId>;
  readonly originalPath: Option.Option<string>;
}

/** @hime5 vite-plus-adopt.resolution-types.resolved-module */
export interface ResolvedModule {
  readonly resolvedFileName: string;
  readonly originalPath: Option.Option<string>;
  readonly extension: string;
  readonly isExternalLibraryImport: boolean;
  readonly packageId: Option.Option<PackageId>;
  readonly resolvedUsingTsExtension: boolean;
}

/** @hime5 vite-plus-adopt.resolution-types.resolution-result */
export interface ResolutionResult {
  readonly resolvedModule: Option.Option<ResolvedModule>;
  readonly alternateResult: Option.Option<string>;
}

/** @hime5 vite-plus-adopt.resolution-types.package-json-content */
export type PackageJsonContent = Readonly<Record<string, unknown>>;

/** @hime5 vite-plus-adopt.resolution-types.version-paths */
export interface VersionPaths {
  readonly version: string;
  readonly paths: Readonly<Record<string, unknown>>;
}

/** @hime5 vite-plus-adopt.resolution-types.package-json-contents */
export interface PackageJsonContents {
  readonly packageJsonContent: PackageJsonContent;
  readonly versionPaths: (
    compute: () => Option.Option<VersionPaths>,
  ) => Option.Option<VersionPaths>;
  readonly peerDependencies: (compute: () => Option.Option<string>) => Option.Option<string>;
}

/** @hime5 vite-plus-adopt.resolution-types.package-json-info */
export interface PackageJsonInfo {
  readonly packageDirectory: string;
  readonly contents: PackageJsonContents;
}

/** @hime5 vite-plus-adopt.resolution-types.missing-package-json */
export interface MissingPackageJson {
  readonly packageDirectory: string;
  readonly directoryExists: boolean;
}

/** @hime5 vite-plus-adopt.resolution-types.package-json-cache-entry */
export type PackageJsonCacheEntry =
  | { readonly kind: "found"; readonly info: PackageJsonInfo }
  | { readonly kind: "missing"; readonly missing: MissingPackageJson };

/** @hime5 vite-plus-adopt.resolution-types.package-json-cache */
export interface PackageJsonCache {
  readonly get: (packageJsonPath: string) => Option.Option<PackageJsonCacheEntry>;
  readonly set: (packageJsonPath: string, entry: PackageJsonCacheEntry) => void;
}

/** @hime5 vite-plus-adopt.resolution-types.resolution-cache-key */
export interface ResolutionCacheKey {
  readonly name: string;
  readonly mode: Option.Option<ResolutionMode>;
  readonly directory: string;
}

/** @hime5 vite-plus-adopt.resolution-types.module-resolution-cache */
export interface ModuleResolutionCache {
  readonly packageJson: PackageJsonCache;
  readonly getFromDirectory: (key: ResolutionCacheKey) => Option.Option<ResolutionResult>;
  readonly setForDirectory: (key: ResolutionCacheKey, result: ResolutionResult) => void;
  readonly getFromNonRelative: (key: ResolutionCacheKey) => Option.Option<ResolutionResult>;
  readonly setForNonRelative: (key: ResolutionCacheKey, result: ResolutionResult) => void;
}

/** @hime5 vite-plus-adopt.resolution-types.outcome */
export interface Outcome {
  readonly markResolvedPackageDirectory: () => void;
  readonly resolvedPackageDirectory: () => boolean;
  readonly rememberResultFromCache: (result: ResolutionResult) => void;
  readonly resultFromCache: () => Option.Option<ResolutionResult>;
}

/** @hime5 vite-plus-adopt.resolution-types.nested-resolution */
export interface NestedResolution {
  readonly moduleName: string;
  readonly containingDirectory: string;
  readonly extensions: Extensions;
}

/** @hime5 vite-plus-adopt.resolution-types.trace-sink */
export type TraceSink = (message: string) => void;

/** @hime5 vite-plus-adopt.resolution-types.resolution-state */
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

/** @hime5 vite-plus-adopt.resolution-types.search-result */
export type SearchResult = Option.Option<Option.Option<Resolved>>;
