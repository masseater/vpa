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

/** Compiler options beyond the module settings that a host accepts. */
export type ExtraOptions = Readonly<
  Pick<RawCompilerOptions, "allowJs" | "checkJs" | "noDtsResolution">
>;

/** Read-only view of the files of installed packages that module resolution looks through. */
export interface PackageFileSystem {
  readonly fileExists: (path: string) => boolean;
  readonly directoryExists: (path: string) => boolean;
  readonly tryReadFile: (path: string) => string | undefined;
  readonly listFiles: () => readonly string[];
}

/** Package a resolved module belongs to, in the shape the TypeScript API reports. */
export interface TsPackageId {
  readonly name: string;
  readonly subModuleName: string;
  readonly version: string;
  readonly peerDependencies: string | undefined;
}

/** A resolved module in the shape the TypeScript API reports. */
export interface TsResolvedModule {
  readonly resolvedFileName: string;
  readonly originalPath: string | undefined;
  readonly extension: string;
  readonly isExternalLibraryImport: boolean;
  readonly packageId: TsPackageId | undefined;
  readonly resolvedUsingTsExtension: boolean;
}

/** Result of resolving a module name in the shape the TypeScript API reports. */
export interface TsResolution {
  readonly resolvedModule: TsResolvedModule | undefined;
}

/** A cached module resolution with its TypeScript-shaped form and the trace that produced it. */
export interface CachedResolution {
  readonly result: ResolutionResult;
  readonly resolution: TsResolution;
  readonly trace: readonly string[];
}

/**
 * What decided whether a file is ESM or CommonJS: its extension, a package.json type field, or the
 * field's absence.
 */
export type ModuleKindReason = "extension" | "type" | "no:type";

/** The module format detected for a file and the file that decided it. */
export interface ModuleKindInfo {
  readonly detectedKind: number;
  readonly detectedReason: ModuleKindReason;
  readonly reasonFileName: string;
}

/**
 * Compiler host that resolves modules and type references, reads source files and reports module
 * formats.
 */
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

/**
 * Virtual path the default library file is served from.
 * @hime5 vite-plus-adopt.host-types.lib-file-name
 */
export const LIB_FILE_NAME = "/node_modules/typescript/lib/lib.d.ts";
