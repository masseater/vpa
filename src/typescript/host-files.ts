import { Option, Predicate } from "effect";
import { ModuleKind } from "tsrs/sync";

import { fileExtensionIsOneOf, getAnyExtensionFromPath } from "./extensions.ts";
import type { ModuleKindInfo, ModuleKindReason } from "./host-types.ts";
import { pathContainsNodeModules } from "./node-modules-paths.ts";
import { getPackageScopeForPath } from "./package-json.ts";
import { combinePaths, getDirectoryPath, getNormalizedAbsolutePath, toPath } from "./paths.ts";
import type {
  PackageJsonCache,
  PackageJsonInfo,
  ResolutionKind,
  ResolutionMode,
  ResolutionState,
  ResolverHost,
} from "./resolution-types.ts";
import { NO_FEATURES, createOutcome } from "./resolver-state.ts";
import { resolveNestedModule } from "./resolver.ts";

/**
 * What deciding a file's module format needs: the resolver host, the resolution kind and the
 * package.json cache.
 */
export interface FileFormatSource {
  readonly host: ResolverHost;
  readonly kind: ResolutionKind;
  readonly packageJsonCache: PackageJsonCache;
}

/**
 * Per-file answers about module format: the implied format, the detected module kind with its
 * reason and the governing package.json.
 */
export interface FileFormats {
  readonly impliedFormat: (fileName: string) => Option.Option<ResolutionMode>;
  readonly moduleKind: (fileName: string) => Option.Option<ModuleKindInfo>;
  readonly packageJsonScopeFor: (fileName: string) => Option.Option<PackageJsonInfo>;
}

/**
 * File extensions that always mean an ES module.
 * @hime5 vite-plus-adopt.host-files.esm-extensions
 */
const ESM_EXTENSIONS = [".d.mts", ".mts", ".mjs"];

/**
 * File extensions that always mean a CommonJS module.
 * @hime5 vite-plus-adopt.host-files.cjs-extensions
 */
const CJS_EXTENSIONS = [".d.cts", ".cts", ".cjs"];

/**
 * Extensions that fix the module format on their own, without reading package.json.
 * @hime5 vite-plus-adopt.host-files.explicit-format-extensions
 */
const EXPLICIT_FORMAT_EXTENSIONS = [...ESM_EXTENSIONS, ...CJS_EXTENSIONS];

/**
 * Extensions whose module format comes from the type field of the nearest package.json.
 * @hime5 vite-plus-adopt.host-files.lookup-extensions
 */
const LOOKUP_EXTENSIONS = [".d.ts", ".ts", ".tsx", ".js", ".jsx"];

/**
 * Extensions that make the extension itself the reason a file's module kind was detected.
 * @hime5 vite-plus-adopt.host-files.module-syntax-extensions
 */
const MODULE_SYNTAX_EXTENSIONS: ReadonlySet<string> = new Set(EXPLICIT_FORMAT_EXTENSIONS);

/**
 * Compiler module kind reported for each implied resolution mode.
 * @hime5 vite-plus-adopt.host-files.detected-kinds
 */
const DETECTED_KINDS: Readonly<Record<ResolutionMode, number>> = {
  ESNext: ModuleKind.ESNext,
  CommonJS: ModuleKind.CommonJS,
};

/**
 * Minimal resolution state for finding a file's package.json scope, with or without the shared
 * cache.
 */
const lookupState = (
  source: FileFormatSource,
  packageJsonCache: Option.Option<PackageJsonCache>,
): ResolutionState => ({
  host: source.host,
  trace: Option.none(),
  options: { moduleResolution: source.kind, noDtsResolution: false },
  cache: Option.none(),
  packageJsonCache,
  features: NO_FEATURES,
  conditions: [],
  candidateIsFromPackageJsonField: false,
  outcome: createOutcome(),
  resolveNested: resolveNestedModule,
});

/**
 * Tells whether a file's format depends on package.json: under Node16 resolution or inside
 * node_modules, for ambiguous extensions.
 */
const shouldLookupPackageJson = (kind: ResolutionKind, path: string): boolean =>
  (kind === "Node16" || pathContainsNodeModules(path)) &&
  fileExtensionIsOneOf(path, LOOKUP_EXTENSIONS);

/** Tells whether a package.json declares its files as ES modules. */
const isModuleScope = (info: PackageJsonInfo): boolean =>
  info.contents.packageJsonContent["type"] === "module";

/** Format implied by a package scope, ES modules when its type is module and CommonJS otherwise. */
const formatOfScope = (scope: Option.Option<PackageJsonInfo>): ResolutionMode => {
  if (Option.exists(scope, isModuleScope)) {
    return "ESNext";
  }
  return "CommonJS";
};

/** Finds the package.json that governs a path, using the shared cache. */
const cachedScope = (source: FileFormatSource, path: string): Option.Option<PackageJsonInfo> =>
  getPackageScopeForPath(path, lookupState(source, Option.some(source.packageJsonCache)));

/**
 * Decides whether a file is an ES module or CommonJS from its extension or its package.json, or
 * none when neither decides it.
 */
const impliedFormatOf = (
  source: FileFormatSource,
  fileName: string,
): Option.Option<ResolutionMode> => {
  const path = toPath(fileName);
  if (fileExtensionIsOneOf(path, ESM_EXTENSIONS)) {
    return Option.some("ESNext");
  }
  if (fileExtensionIsOneOf(path, CJS_EXTENSIONS)) {
    return Option.some("CommonJS");
  }
  if (!shouldLookupPackageJson(source.kind, path)) {
    return Option.none();
  }
  const scope = cachedScope(source, getDirectoryPath(path));
  return scope.pipe(formatOfScope, Option.some);
};

/** Reports whether a package.json set the module kind through its type field or by lacking one. */
const scopeReason = (info: PackageJsonInfo): ModuleKindReason => {
  if (Predicate.isTruthy(info.contents.packageJsonContent["type"])) {
    return "type";
  }
  return "no:type";
};

/**
 * Explains why a file got its module kind and which file decided it: its extension or its
 * package.json.
 */
const reasonFor = (
  source: FileFormatSource,
  fileName: string,
): Pick<ModuleKindInfo, "detectedReason" | "reasonFileName"> => {
  if (MODULE_SYNTAX_EXTENSIONS.has(getAnyExtensionFromPath(fileName))) {
    return { detectedReason: "extension", reasonFileName: fileName };
  }
  return Option.match(cachedScope(source, fileName), {
    onNone: () => ({ detectedReason: "no:type", reasonFileName: fileName }),
    onSome: (info) => ({
      detectedReason: scopeReason(info),
      reasonFileName: combinePaths(info.packageDirectory, "package.json"),
    }),
  });
};

/**
 * Detected module kind of a file with the reason and file that decided it, as the host reports it.
 */
const moduleKindOf = (source: FileFormatSource, fileName: string): Option.Option<ModuleKindInfo> =>
  impliedFormatOf(source, fileName).pipe(
    Option.map((format) => ({
      detectedKind: DETECTED_KINDS[format],
      ...reasonFor(source, fileName),
    })),
  );

/**
 * Finds the package.json governing a file whose format depends on one, without the shared cache.
 */
const packageJsonScopeOf = (
  source: FileFormatSource,
  fileName: string,
): Option.Option<PackageJsonInfo> => {
  const path = getNormalizedAbsolutePath(fileName, "/");
  if (
    fileExtensionIsOneOf(path, EXPLICIT_FORMAT_EXTENSIONS) ||
    !shouldLookupPackageJson(source.kind, path)
  ) {
    return Option.none();
  }
  return getPackageScopeForPath(getDirectoryPath(path), lookupState(source, Option.none()));
};

/** Builds the module format queries the program host answers for each file. */
export const createFileFormats = (source: FileFormatSource): FileFormats => ({
  impliedFormat: (fileName) => impliedFormatOf(source, fileName),
  moduleKind: (fileName) => moduleKindOf(source, fileName),
  packageJsonScopeFor: (fileName) => packageJsonScopeOf(source, fileName),
});
