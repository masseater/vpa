import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { SourceFile } from "tsrs/ast";

import { dual3 } from "#/dual.ts";

import { fileExtensionIsOneOf } from "./extensions.ts";
import { getDefaultResolutionModeForFile } from "./module-mode.ts";
import { combinePaths, getBaseFileName, getDirectoryPath, normalizePath } from "./paths.ts";
import { createProgramBuild } from "./program-build.ts";
import type {
  FileRequest,
  IncludeSourceFile,
  ProgramBuild,
  ProgramFiles,
  ProgramHost,
  ProgramOptions,
} from "./program-build.ts";
import { processImportedModules } from "./program-imports.ts";
import { modeFromNumber } from "./resolution-mode-numbers.ts";
import { setPackageJsonScope } from "./source-file.ts";

/** One file being processed for references, with the build it belongs to and how it was reached. */
interface ReferenceWalk {
  readonly build: ProgramBuild;
  readonly include: IncludeSourceFile;
  readonly sourceFile: SourceFile;
  readonly isDefaultLib: boolean;
}

/**
 * TypeScript source and declaration extensions a program always accepts.
 * @hime5 vite-plus-adopt.program.ts-extensions
 */
const TS_EXTENSIONS = [".ts", ".tsx", ".d.ts", ".cts", ".d.cts", ".mts", ".d.mts"];

/**
 * JavaScript extensions a program accepts only when allowJs is on.
 * @hime5 vite-plus-adopt.program.js-extensions
 */
const JS_EXTENSIONS = [".js", ".jsx", ".mjs", ".cjs"];

/**
 * Extensions tried in order when a referenced file name has none.
 * @hime5 vite-plus-adopt.program.implicit-extensions
 */
const IMPLICIT_EXTENSIONS = [".ts", ".tsx", ".d.ts"];

/**
 * node_modules nesting depth of a file reached directly from the project.
 * @hime5 vite-plus-adopt.program.outside-node-modules
 */
const OUTSIDE_NODE_MODULES = 0;

/**
 * Root count of an empty program, which then gets no default library.
 * @hime5 vite-plus-adopt.program.no-roots
 */
const NO_ROOTS = 0;

/**
 * How deep into node_modules JavaScript imports are followed, zero as in the compiler's default.
 * @hime5 vite-plus-adopt.program.max-node-module-js-depth
 */
const MAX_NODE_MODULE_JS_DEPTH = 0;

/** Extensions a program includes under its options, adding JavaScript when allowJs is set. */
const supportedExtensions = (options: ProgramOptions): readonly string[] => {
  if (options.allowJs) {
    return [...TS_EXTENSIONS, ...JS_EXTENSIONS, ".json"];
  }
  return [...TS_EXTENSIONS, ".json"];
};

/** Adds a requested file to the program, trying implicit extensions when the name has none. */
const processSourceFile = (
  build: ProgramBuild,
  request: FileRequest,
  include: IncludeSourceFile,
): void => {
  const { fileName } = request;
  if (Str.includes(".")(getBaseFileName(fileName))) {
    if (fileExtensionIsOneOf(Str.toLowerCase(fileName), supportedExtensions(build.options))) {
      include(build, request);
    }
    return;
  }
  pipe(
    IMPLICIT_EXTENSIONS,
    Arr.some((extension) =>
      Option.isSome(include(build, { ...request, fileName: `${fileName}${extension}` })),
    ),
  );
};

/** Follows the /// <reference path> directives of a file. */
const processReferencedFiles = (walk: ReferenceWalk): void => {
  const directory = getDirectoryPath(walk.sourceFile.fileName);
  for (const reference of walk.sourceFile.referencedFiles) {
    const fileName = normalizePath(combinePaths(directory, reference.fileName));
    processSourceFile(
      walk.build,
      { fileName, isDefaultLib: walk.isDefaultLib, packageId: Option.none() },
      walk.include,
    );
  }
};

/** Resolves and includes the /// <reference types> directives of a file. */
const processTypeReferenceDirectives = (walk: ReferenceWalk): void => {
  const { build, sourceFile } = walk;
  const fileMode = getDefaultResolutionModeForFile(sourceFile, build.host.modeOptions);
  for (const reference of sourceFile.typeReferenceDirectives) {
    const mode = modeFromNumber(reference.resolutionMode).pipe(Option.orElse(() => fileMode));
    const lookup = { name: reference.fileName, containingFile: sourceFile.fileName, mode };
    for (const resolved of Option.toArray(build.host.resolveTypeReference(lookup))) {
      build.depth.enter(resolved.isExternalLibraryImport);
      const request = {
        fileName: resolved.resolvedFileName,
        isDefaultLib: false,
        packageId: resolved.packageId,
      };
      processSourceFile(build, request, walk.include);
      build.depth.leave(resolved.isExternalLibraryImport);
    }
  }
};

/** Includes the lib files named by /// <reference lib> directives. */
const processLibReferenceDirectives = (walk: ReferenceWalk): void => {
  const libDirectory = getDirectoryPath(walk.build.host.defaultLibFileName);
  for (const reference of walk.sourceFile.libReferenceDirectives) {
    const fileName = combinePaths(libDirectory, `lib.${Str.toLowerCase(reference.fileName)}.d.ts`);
    processSourceFile(
      walk.build,
      { fileName, isDefaultLib: true, packageId: Option.none() },
      walk.include,
    );
  }
};

/** Follows every kind of triple-slash reference in a file. */
const processReferences = (walk: ReferenceWalk): void => {
  processReferencedFiles(walk);
  processTypeReferenceDirectives(walk);
  processLibReferenceDirectives(walk);
};

/** Processes the imports of a file whose imports were skipped earlier. */
const resumeImports = (walk: ReferenceWalk): void => {
  walk.build.registry.setFlag(walk.sourceFile.fileName, "elided", false);
  processImportedModules(walk.build, walk.sourceFile, walk.include);
};

/**
 * Tells whether a file first found inside node_modules is now reached directly from the project.
 */
const isReachedFromRoot = (walk: ReferenceWalk): boolean =>
  walk.build.registry.hasFlag(walk.sourceFile.fileName, "foundInNodeModules") &&
  walk.build.depth.current() === OUTSIDE_NODE_MODULES;

/** Tells whether a file with skipped imports is now shallow enough to follow them. */
const canResumeElided = (walk: ReferenceWalk): boolean =>
  walk.build.registry.hasFlag(walk.sourceFile.fileName, "elided") &&
  walk.build.depth.current() < MAX_NODE_MODULE_JS_DEPTH;

/** Treats a file found in node_modules as a project file, processing its references and imports. */
const promoteToRoot = (walk: ReferenceWalk): void => {
  walk.build.registry.setFlag(walk.sourceFile.fileName, "foundInNodeModules", false);
  processReferences(walk);
  resumeImports(walk);
};

/**
 * Conditions under which an already included file is processed again, each paired with the work to
 * do.
 * @hime5 vite-plus-adopt.program.revisits
 */
const REVISITS: readonly (readonly [
  (walk: ReferenceWalk) => boolean,
  (walk: ReferenceWalk) => void,
])[] = [
  [isReachedFromRoot, promoteToRoot],
  [canResumeElided, resumeImports],
];

/** Applies the first revisit whose condition holds to a file seen before. */
const revisitExisting = (walk: ReferenceWalk): void => {
  const revisit = Arr.findFirst(REVISITS, ([applies]) => applies(walk));
  for (const [, apply] of Option.toArray(revisit)) {
    apply(walk);
  }
};

/** Registers a newly loaded file and follows its references and imports. */
const addNewFile = (walk: ReferenceWalk, fileName: string): void => {
  const { build, sourceFile } = walk;
  const insideNodeModules = build.depth.current() > OUTSIDE_NODE_MODULES;
  build.registry.setFlag(fileName, "foundInNodeModules", insideNodeModules);
  setPackageJsonScope(sourceFile, build.host.packageJsonScopeFor(fileName));
  processReferences(walk);
  processImportedModules(build, sourceFile, walk.include);
  build.registry.include({ fileName, sourceFile }, walk.isDefaultLib);
};

/** Reuses the file already loaded for the same package version, otherwise records the new one. */
const recordOrReuseDuplicate = (
  build: ProgramBuild,
  request: FileRequest,
  file: Option.Option<SourceFile>,
): Option.Option<SourceFile> => {
  const duplicate = request.packageId.pipe(
    Option.flatMap((id) => build.registry.fileForPackage(id)),
  );
  if (Option.isNone(duplicate)) {
    build.registry.record(request, file);
    return duplicate;
  }
  build.registry.record(request, duplicate);
  build.registry.include({ fileName: request.fileName, sourceFile: duplicate.value }, false);
  return duplicate;
};

/**
 * Adds a file to the program once, revisiting it when seen again and sharing duplicate package
 * files.
 */
const includeSourceFile: IncludeSourceFile = (build, request) => {
  const walkOf = (sourceFile: SourceFile): ReferenceWalk => ({
    build,
    include: includeSourceFile,
    sourceFile,
    isDefaultLib: request.isDefaultLib,
  });
  const existing = build.registry.lookup(request.fileName);
  if (Option.isSome(existing)) {
    for (const sourceFile of Option.toArray(existing.value)) {
      revisitExisting(walkOf(sourceFile));
    }
    return existing.value;
  }
  const file = build.host.getSourceFile(request.fileName);
  return recordOrReuseDuplicate(build, request, file).pipe(
    Option.orElse(() => {
      for (const sourceFile of Option.toArray(file)) {
        addNewFile(walkOf(sourceFile), request.fileName);
      }
      return file;
    }),
  );
};

/**
 * Collects every file a program contains from its root names, as the TypeScript compiler's
 * createProgram does, plus the default library.
 */
export const createProgramFiles = dual3(
  (rootNames: readonly string[], options: ProgramOptions, host: ProgramHost): ProgramFiles => {
    const build = createProgramBuild(host, options);
    for (const rootName of rootNames) {
      const request = {
        fileName: normalizePath(rootName),
        isDefaultLib: false,
        packageId: Option.none(),
      };
      processSourceFile(build, request, includeSourceFile);
    }
    if (rootNames.length > NO_ROOTS) {
      const request = {
        fileName: host.defaultLibFileName,
        isDefaultLib: true,
        packageId: Option.none(),
      };
      processSourceFile(build, request, includeSourceFile);
    }
    return build.registry.result();
  },
);
