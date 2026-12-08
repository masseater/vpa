import type { Option } from "effect";
import type { SourceFile } from "tsrs/ast";
import type { RawCompilerOptions } from "tsrs/sync";

import type { ModeOptions } from "./module-mode.ts";
import type { ModuleNameRequest, TypeReferenceLookup } from "./program-build.ts";
import type {
  PackageJsonInfo,
  ResolutionKind,
  ResolutionResult,
  ResolverHost,
} from "./resolution-types.ts";
import type { ResolvedTypeReference } from "./type-reference.ts";

export type ExtraOptions = Readonly<
  Pick<RawCompilerOptions, "allowJs" | "checkJs" | "noDtsResolution">
>;

export interface PackageFileSystem {
  readonly fileExists: (path: string) => boolean;
  readonly directoryExists: (path: string) => boolean;
  readonly tryReadFile: (path: string) => string | undefined;
  readonly listFiles: () => readonly string[];
}

export interface TsPackageId {
  readonly name: string;
  readonly subModuleName: string;
  readonly version: string;
  readonly peerDependencies: string | undefined;
}

export interface TsResolvedModule {
  readonly resolvedFileName: string;
  readonly originalPath: string | undefined;
  readonly extension: string;
  readonly isExternalLibraryImport: boolean;
  readonly packageId: TsPackageId | undefined;
  readonly resolvedUsingTsExtension: boolean;
}

export interface TsResolution {
  readonly resolvedModule: TsResolvedModule | undefined;
}

export interface CachedResolution {
  readonly result: ResolutionResult;
  readonly resolution: TsResolution;
  readonly trace: readonly string[];
}

export type ModuleKindReason = "extension" | "type" | "no:type";

export interface ModuleKindInfo {
  readonly detectedKind: number;
  readonly detectedReason: ModuleKindReason;
  readonly reasonFileName: string;
}

export interface HostWrapperCore {
  readonly kind: ResolutionKind;
  readonly modeOptions: ModeOptions;
  readonly resolverHost: ResolverHost;
  readonly compilerOptions: Readonly<Record<string, number | boolean>>;
  readonly getSourceFile: (fileName: string) => Option.Option<SourceFile>;
  readonly getSourceFileFromCache: (fileName: string) => Option.Option<SourceFile>;
  readonly getModuleKindForFile: (fileName: string) => Option.Option<ModuleKindInfo>;
  readonly resolve: (request: ModuleNameRequest) => CachedResolution;
  readonly getTrace: (request: ModuleNameRequest) => Option.Option<readonly string[]>;
  readonly packageJsonScopeFor: (fileName: string) => Option.Option<PackageJsonInfo>;
  readonly resolveTypeReference: (
    request: TypeReferenceLookup,
  ) => Option.Option<ResolvedTypeReference>;
}

/** @hime5 vite-plus-adopt.host-types.lib-file-name Virtual path the default library file is served from. */
export const LIB_FILE_NAME = "/node_modules/typescript/lib/lib.d.ts";
