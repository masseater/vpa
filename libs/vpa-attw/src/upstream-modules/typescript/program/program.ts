import { DECLARATION_EXTENSION, JSON_EXTENSION, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { SourceFile } from "tsrs/ast";

import { dual3 } from "#/upstream-modules/typescript/dual.ts";
import {
  combinePaths,
  getBaseFileName,
  getDirectoryPath,
  normalizePath,
} from "#/upstream-modules/typescript/paths/index.ts";
import {
  JS_EXTENSIONS,
  TS_EXTENSIONS,
  fileExtensionIsOneOf,
  modeFromNumber,
} from "#/upstream-modules/typescript/resolution/index.ts";
import { setPackageJsonScope } from "#/upstream-modules/typescript/source-file.ts";

import { getDefaultResolutionModeForFile } from "./module-mode.ts";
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

/** @hime5 vpa-attw.program.resolved-type-reference */
type ResolvedTypeReference = Option.Option.Value<ReturnType<ProgramHost["resolveTypeReference"]>>;

/** @hime5 vpa-attw.program.reference-walk */
interface ReferenceWalk {
  readonly build: ProgramBuild;
  readonly include: IncludeSourceFile;
  readonly sourceFile: SourceFile;
  readonly isDefaultLib: boolean;
}

const IMPLICIT_EXTENSIONS = [SCRIPT_EXTENSION.ts, SCRIPT_EXTENSION.tsx, DECLARATION_EXTENSION.ts];

/** @hime5 vpa-attw.program.outside-node-modules */
const OUTSIDE_NODE_MODULES = 0;

/** @hime5 vpa-attw.program.no-roots */
const NO_ROOTS = 0;

/** @hime5 vpa-attw.program.max-node-module-js-depth */
const MAX_NODE_MODULE_JS_DEPTH = 0;

const supportedExtensions = (options: ProgramOptions): readonly string[] => {
  if (options.allowJs) {
    return [...TS_EXTENSIONS, ...JS_EXTENSIONS, JSON_EXTENSION];
  }
  return [...TS_EXTENSIONS, JSON_EXTENSION];
};

const processSourceFile = (
  build: ProgramBuild,
  request: FileRequest,
  include: IncludeSourceFile,
): Option.Option<SourceFile> => {
  const { fileName } = request;
  if (Str.includes(".")(getBaseFileName(fileName))) {
    if (fileExtensionIsOneOf(Str.toLowerCase(fileName), supportedExtensions(build.options))) {
      return include(build, request);
    }
    return Option.none();
  }
  return pipe(
    IMPLICIT_EXTENSIONS,
    Arr.findFirst((extension) =>
      include(build, { ...request, fileName: `${fileName}${extension}` }),
    ),
  );
};

const processReferencedFiles = (walk: ReferenceWalk): readonly SourceFile[] => {
  const directory = getDirectoryPath(walk.sourceFile.fileName);
  return pipe(
    walk.sourceFile.referencedFiles,
    Arr.map((reference) =>
      processSourceFile(
        walk.build,
        {
          fileName: normalizePath(combinePaths(directory, reference.fileName)),
          isDefaultLib: walk.isDefaultLib,
          packageId: Option.none(),
        },
        walk.include,
      ),
    ),
    Arr.getSomes,
  );
};

const includeTypeReference =
  ({ build, include }: ReferenceWalk) =>
  (resolved: ResolvedTypeReference): Option.Option<SourceFile> => {
    build.depth.enter(resolved.isExternalLibraryImport);
    const request = {
      fileName: resolved.resolvedFileName,
      isDefaultLib: false,
      packageId: resolved.packageId,
    };
    const included = processSourceFile(build, request, include);
    build.depth.leave(resolved.isExternalLibraryImport);
    return included;
  };

const processTypeReferenceDirectives = (walk: ReferenceWalk): readonly SourceFile[] => {
  const { build, sourceFile } = walk;
  const fileMode = getDefaultResolutionModeForFile(sourceFile, build.host.modeOptions);
  return pipe(
    sourceFile.typeReferenceDirectives,
    Arr.map(({ fileName: name, resolutionMode }) => {
      const mode = modeFromNumber(resolutionMode).pipe(Option.orElse(() => fileMode));
      return build.host
        .resolveTypeReference({ name, containingFile: sourceFile.fileName, mode })
        .pipe(Option.flatMap(includeTypeReference(walk)));
    }),
    Arr.getSomes,
  );
};

const processLibReferenceDirectives = (walk: ReferenceWalk): readonly SourceFile[] => {
  const libDirectory = getDirectoryPath(walk.build.host.defaultLibFileName);
  return pipe(
    walk.sourceFile.libReferenceDirectives,
    Arr.map(({ fileName }) =>
      processSourceFile(
        walk.build,
        {
          fileName: combinePaths(libDirectory, `lib.${Str.toLowerCase(fileName)}.d.ts`),
          isDefaultLib: true,
          packageId: Option.none(),
        },
        walk.include,
      ),
    ),
    Arr.getSomes,
  );
};

const processReferences = (walk: ReferenceWalk): readonly SourceFile[] => [
  ...processReferencedFiles(walk),
  ...processTypeReferenceDirectives(walk),
  ...processLibReferenceDirectives(walk),
];

const resumeImports = (walk: ReferenceWalk): readonly SourceFile[] => {
  walk.build.registry.setFlag(walk.sourceFile.fileName, "elided", false);
  return processImportedModules(walk.build, walk.sourceFile, walk.include);
};

const isReachedFromRoot = (walk: ReferenceWalk): boolean =>
  walk.build.registry.hasFlag(walk.sourceFile.fileName, "foundInNodeModules") &&
  walk.build.depth.current() === OUTSIDE_NODE_MODULES;

const canResumeElided = (walk: ReferenceWalk): boolean =>
  walk.build.registry.hasFlag(walk.sourceFile.fileName, "elided") &&
  walk.build.depth.current() < MAX_NODE_MODULE_JS_DEPTH;

const promoteToRoot = (walk: ReferenceWalk): readonly SourceFile[] => {
  walk.build.registry.setFlag(walk.sourceFile.fileName, "foundInNodeModules", false);
  return [...processReferences(walk), ...resumeImports(walk)];
};

/** @hime5 vpa-attw.program.revisits */
const REVISITS: readonly (readonly [
  (walk: ReferenceWalk) => boolean,
  (walk: ReferenceWalk) => readonly SourceFile[],
])[] = [
  [isReachedFromRoot, promoteToRoot],
  [canResumeElided, resumeImports],
];

const revisitExisting = (walk: ReferenceWalk): readonly SourceFile[] =>
  pipe(
    REVISITS,
    Arr.findFirst(([applies]) => applies(walk)),
    Option.match({ onNone: () => [], onSome: ([, apply]) => apply(walk) }),
  );

const addNewFile = (walk: ReferenceWalk, fileName: string): SourceFile => {
  const { build, sourceFile } = walk;
  const insideNodeModules = build.depth.current() > OUTSIDE_NODE_MODULES;
  build.registry.setFlag(fileName, "foundInNodeModules", insideNodeModules);
  setPackageJsonScope(sourceFile, build.host.packageJsonScopeFor(fileName));
  processReferences(walk);
  processImportedModules(build, sourceFile, walk.include);
  build.registry.include({ fileName, sourceFile }, walk.isDefaultLib);
  return sourceFile;
};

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
    Option.orElse(() =>
      pipe(
        file,
        Option.map((sourceFile) => addNewFile(walkOf(sourceFile), request.fileName)),
      ),
    ),
  );
};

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
