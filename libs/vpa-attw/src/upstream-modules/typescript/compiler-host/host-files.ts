import { DECLARATION_EXTENSION, PACKAGE_JSON_FILE, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { Option, Predicate } from "effect";
import { ModuleKind } from "tsrs/sync";

import { getPackageScopeForPath } from "#/upstream-modules/typescript/package-json/index.ts";
import {
  combinePaths,
  getDirectoryPath,
  getNormalizedAbsolutePath,
  pathContainsNodeModules,
  toPath,
} from "#/upstream-modules/typescript/paths/index.ts";
import {
  EMIT_MODULE_KIND,
  fileExtensionIsOneOf,
  getAnyExtensionFromPath,
} from "#/upstream-modules/typescript/resolution/index.ts";
import type {
  PackageJsonCache,
  PackageJsonInfo,
  ResolutionKind,
  ResolutionMode,
  ResolutionState,
  ResolverHost,
} from "#/upstream-modules/typescript/resolution/index.ts";
import {
  NO_FEATURES,
  createOutcome,
  resolveNestedModule,
} from "#/upstream-modules/typescript/resolver/index.ts";

import type { ModuleKindInfo, ModuleKindReason } from "./host-types.ts";

/** @hime5 vpa-attw.host-files.file-format-source */
export interface FileFormatSource {
  readonly host: ResolverHost;
  readonly kind: ResolutionKind;
  readonly packageJsonCache: PackageJsonCache;
}

/** @hime5 vpa-attw.host-files.file-formats */
export interface FileFormats {
  readonly impliedFormat: (fileName: string) => Option.Option<ResolutionMode>;
  readonly moduleKind: (fileName: string) => Option.Option<ModuleKindInfo>;
  readonly packageJsonScopeFor: (fileName: string) => Option.Option<PackageJsonInfo>;
}

const ESM_EXTENSIONS = [DECLARATION_EXTENSION.mts, SCRIPT_EXTENSION.mts, SCRIPT_EXTENSION.mjs];

const CJS_EXTENSIONS = [DECLARATION_EXTENSION.cts, SCRIPT_EXTENSION.cts, SCRIPT_EXTENSION.cjs];

const EXPLICIT_FORMAT_EXTENSIONS = [...ESM_EXTENSIONS, ...CJS_EXTENSIONS];

const LOOKUP_EXTENSIONS = [
  DECLARATION_EXTENSION.ts,
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.tsx,
  SCRIPT_EXTENSION.js,
  SCRIPT_EXTENSION.jsx,
];

const MODULE_SYNTAX_EXTENSIONS: ReadonlySet<string> = new Set(EXPLICIT_FORMAT_EXTENSIONS);

/** @hime5 vpa-attw.host-files.detected-kinds */
const DETECTED_KINDS: Readonly<Record<ResolutionMode, number>> = {
  ESNext: ModuleKind.ESNext,
  CommonJS: ModuleKind.CommonJS,
};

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

const shouldLookupPackageJson = (kind: ResolutionKind, path: string): boolean =>
  (kind === "Node16" || pathContainsNodeModules(path)) &&
  fileExtensionIsOneOf(path, LOOKUP_EXTENSIONS);

const isModuleScope = (info: PackageJsonInfo): boolean =>
  info.contents.packageJsonContent["type"] === "module";

const formatOfScope = (scope: Option.Option<PackageJsonInfo>): ResolutionMode => {
  if (Option.exists(scope, isModuleScope)) {
    return EMIT_MODULE_KIND.ESNext;
  }
  return EMIT_MODULE_KIND.CommonJS;
};

const cachedScope = (source: FileFormatSource, path: string): Option.Option<PackageJsonInfo> =>
  getPackageScopeForPath(path, lookupState(source, Option.some(source.packageJsonCache)));

const impliedFormatOf = (
  source: FileFormatSource,
  fileName: string,
): Option.Option<ResolutionMode> => {
  const path = toPath(fileName);
  if (fileExtensionIsOneOf(path, ESM_EXTENSIONS)) {
    return Option.some(EMIT_MODULE_KIND.ESNext);
  }
  if (fileExtensionIsOneOf(path, CJS_EXTENSIONS)) {
    return Option.some(EMIT_MODULE_KIND.CommonJS);
  }
  if (!shouldLookupPackageJson(source.kind, path)) {
    return Option.none();
  }
  const scope = cachedScope(source, getDirectoryPath(path));
  return scope.pipe(formatOfScope, Option.some);
};

const scopeReason = (info: PackageJsonInfo): ModuleKindReason => {
  if (Predicate.isTruthy(info.contents.packageJsonContent["type"])) {
    return "type";
  }
  return "no:type";
};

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
      reasonFileName: combinePaths(info.packageDirectory, PACKAGE_JSON_FILE),
    }),
  });
};

const moduleKindOf = (source: FileFormatSource, fileName: string): Option.Option<ModuleKindInfo> =>
  impliedFormatOf(source, fileName).pipe(
    Option.map((format) => ({
      detectedKind: DETECTED_KINDS[format],
      ...reasonFor(source, fileName),
    })),
  );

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

export const createFileFormats = (source: FileFormatSource): FileFormats => ({
  impliedFormat: (fileName) => impliedFormatOf(source, fileName),
  moduleKind: (fileName) => moduleKindOf(source, fileName),
  packageJsonScopeFor: (fileName) => packageJsonScopeOf(source, fileName),
});
