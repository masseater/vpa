import { Option } from "effect";
import { ModuleKind, ModuleResolutionKind } from "tsrs/sync";

import { createFileFormats } from "./host-files.ts";
import { createResolutionStore } from "./host-resolutions.ts";
import { createSourceFileStore } from "./host-sources.ts";
import { LIB_FILE_NAME } from "./host-types.ts";
import type { HostWrapperCore, PackageFileSystem } from "./host-types.ts";
import type { ModeOptions } from "./module-mode.ts";
import { createModuleResolutionCache } from "./resolution-cache.ts";
import type { ResolutionKind, ResolverHost } from "./resolution-types.ts";
import { resolveTypeReferenceDirective } from "./type-reference.ts";

/**
 * What a compiler host is built from: the package's files, the module resolution mode and the
 * minimal standard library text.
 */
export interface HostSource {
  readonly fs: PackageFileSystem;
  readonly kind: ResolutionKind;
  readonly minimalLib: string;
}

/**
 * Compile target number for the newest ECMAScript, so no syntax is rejected as too new.
 * @hime5 vite-plus-adopt.host-wrapper.target-latest
 */
const TARGET_LATEST = 99;

/**
 * Module emit kind TypeScript pairs with each resolution mode being checked.
 * @hime5 vite-plus-adopt.host-wrapper.module-kinds
 */
const MODULE_KINDS: Readonly<Record<ResolutionKind, number>> = {
  Node10: ModuleKind.CommonJS,
  Node16: ModuleKind.Node16,
  Bundler: ModuleKind.ESNext,
};

/**
 * TypeScript's module resolution setting for each resolution mode being checked.
 * @hime5 vite-plus-adopt.host-wrapper.resolution-kinds
 */
const RESOLUTION_KINDS: Readonly<Record<ResolutionKind, number>> = {
  Node10: ModuleResolutionKind.Node10,
  Node16: ModuleResolutionKind.Node16,
  Bundler: ModuleResolutionKind.Bundler,
};

/**
 * Module option, by name, that decides the import mode of each file under each resolution mode.
 * @hime5 vite-plus-adopt.host-wrapper.mode-modules
 */
const MODE_MODULES: Readonly<Record<ResolutionKind, ModeOptions["module"]>> = {
  Node10: "CommonJS",
  Node16: "Node16",
  Bundler: "ESNext",
};

/** Adapts a package file system to the host the module resolver reads through. */
const resolverHostOf = (fs: PackageFileSystem): ResolverHost => ({
  fileExists: fs.fileExists.bind(fs),
  directoryExists: fs.directoryExists.bind(fs),
  readFile: (path) => Option.fromNullishOr(fs.tryReadFile(path)),
});

/** Reads a file for the compiler, serving the minimal standard library in place of the real one. */
const fileReader =
  (source: HostSource) =>
  (fileName: string): Option.Option<string> => {
    if (fileName === LIB_FILE_NAME) {
      return Option.some(source.minimalLib);
    }
    return Option.fromNullishOr(source.fs.tryReadFile(fileName));
  };

/**
 * Compiler options for checking a package under one resolution mode, with resolution tracing turned
 * on.
 */
const compilerOptionsFor = (kind: ResolutionKind): HostWrapperCore["compilerOptions"] => ({
  moduleResolution: RESOLUTION_KINDS[kind],
  module: MODULE_KINDS[kind],
  target: TARGET_LATEST,
  resolveJsonModule: true,
  traceResolution: true,
});

/** Builds the compiler host that resolves and reads a package's files under one resolution mode. */
export const createHostWrapper = (source: HostSource): HostWrapperCore => {
  const { kind } = source;
  const resolverHost = resolverHostOf(source.fs);
  const normalCache = createModuleResolutionCache();
  const formats = createFileFormats({
    host: resolverHost,
    kind,
    packageJsonCache: normalCache.packageJson,
  });
  const sources = createSourceFileStore({
    read: fileReader(source),
    impliedFormat: formats.impliedFormat,
  });
  const resolutions = createResolutionStore({ host: resolverHost, kind, normalCache });
  return {
    kind,
    modeOptions: { moduleResolution: kind, module: MODE_MODULES[kind] },
    resolverHost,
    compilerOptions: compilerOptionsFor(kind),
    getSourceFile: sources.open,
    getSourceFileFromCache: sources.cached,
    getModuleKindForFile: formats.moduleKind,
    resolve: resolutions.resolve,
    getTrace: resolutions.getTrace,
    packageJsonScopeFor: formats.packageJsonScopeFor,
    resolveTypeReference: ({ name, containingFile, mode }) =>
      resolveTypeReferenceDirective(
        { name, containingFile, options: { moduleResolution: kind, noDtsResolution: false }, mode },
        resolverHost,
      ),
  };
};
