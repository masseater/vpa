import { MutableRef, Option, Function as Fn } from "effect";
import type { SourceFile } from "tsrs/ast";

import type { ModeOptions } from "./module-mode.ts";
import { packageIdToString } from "./package-json.ts";
import { toPath } from "./paths.ts";
import type {
  PackageId,
  PackageJsonInfo,
  ResolutionMode,
  ResolutionResult,
} from "./resolution-types.ts";
import type { ResolvedTypeReference } from "./type-reference.ts";

/** @hime5 vite-plus-adopt.program-build.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.program-build.program-options */
export interface ProgramOptions {
  readonly allowJs: boolean;
  readonly noDtsResolution: boolean;
}

/** @hime5 vite-plus-adopt.program-build.module-name-request */
export interface ModuleNameRequest {
  readonly moduleName: string;
  readonly containingFile: string;
  readonly mode: Option.Option<ResolutionMode>;
  readonly noDtsResolution: boolean;
}

/** @hime5 vite-plus-adopt.program-build.type-reference-lookup */
export interface TypeReferenceLookup {
  readonly name: string;
  readonly containingFile: string;
  readonly mode: Option.Option<ResolutionMode>;
}

/** @hime5 vite-plus-adopt.program-build.program-host */
export interface ProgramHost {
  readonly modeOptions: ModeOptions;
  readonly defaultLibFileName: string;
  readonly getSourceFile: (fileName: string) => Option.Option<SourceFile>;
  readonly resolveModuleName: (request: ModuleNameRequest) => ResolutionResult;
  readonly resolveTypeReference: (
    request: TypeReferenceLookup,
  ) => Option.Option<ResolvedTypeReference>;
  readonly packageJsonScopeFor: (fileName: string) => Option.Option<PackageJsonInfo>;
}

/** @hime5 vite-plus-adopt.program-build.program-file */
export interface ProgramFile {
  readonly fileName: string;
  readonly sourceFile: SourceFile;
}

/** @hime5 vite-plus-adopt.program-build.resolved-module-entry */
export interface ResolvedModuleEntry {
  readonly moduleName: string;
  readonly mode: Option.Option<ResolutionMode>;
  readonly resolution: ResolutionResult;
}

/** @hime5 vite-plus-adopt.program-build.program-files */
export interface ProgramFiles {
  readonly files: readonly ProgramFile[];
  readonly resolvedModules: ReadonlyMap<string, readonly ResolvedModuleEntry[]>;
}

/** @hime5 vite-plus-adopt.program-build.file-request */
export interface FileRequest {
  readonly fileName: string;
  readonly isDefaultLib: boolean;
  readonly packageId: Option.Option<PackageId>;
}

/** @hime5 vite-plus-adopt.program-build.file-flag */
export type FileFlag = "foundInNodeModules" | "elided";

/** @hime5 vite-plus-adopt.program-build.file-registry */
export interface FileRegistry {
  readonly lookup: (fileName: string) => Option.Option<Option.Option<SourceFile>>;
  readonly record: (request: FileRequest, file: Option.Option<SourceFile>) => void;
  readonly include: (file: ProgramFile, isDefaultLib: boolean) => void;
  readonly fileForPackage: (packageId: PackageId) => Option.Option<SourceFile>;
  readonly setFlag: (fileName: string, flag: FileFlag, value: boolean) => void;
  readonly hasFlag: (fileName: string, flag: FileFlag) => boolean;
  readonly recordResolutions: (fileName: string, entries: readonly ResolvedModuleEntry[]) => void;
  readonly result: () => ProgramFiles;
}

/** @hime5 vite-plus-adopt.program-build.depth-counter */
export interface DepthCounter {
  readonly current: () => number;
  readonly enter: (external: boolean) => void;
  readonly leave: (external: boolean) => void;
}

/** @hime5 vite-plus-adopt.program-build.program-build */
export interface ProgramBuild {
  readonly host: ProgramHost;
  readonly options: ProgramOptions;
  readonly registry: FileRegistry;
  readonly depth: DepthCounter;
}

/** @hime5 vite-plus-adopt.program-build.include-source-file */
export type IncludeSourceFile = (
  build: ProgramBuild,
  request: FileRequest,
) => Option.Option<SourceFile>;

/** @hime5 vite-plus-adopt.program-build.outside-node-modules */
const OUTSIDE_NODE_MODULES = 0;

const createDepthCounter = (): DepthCounter => {
  const depth = MutableRef.make(OUTSIDE_NODE_MODULES);
  return {
    current: () => MutableRef.get(depth),
    enter: (external): void => {
      if (external) {
        MutableRef.increment(depth);
      }
    },
    leave: (external): void => {
      if (external) {
        MutableRef.decrement(depth);
      }
    },
  };
};

const createFlagStore = (): Pick<FileRegistry, "hasFlag" | "setFlag"> => {
  const flags = new Map<string, Set<FileFlag>>();
  return {
    hasFlag: (fileName, flag) =>
      Option.fromNullishOr(flags.get(toPath(fileName))).pipe(Option.exists((own) => own.has(flag))),
    setFlag: (fileName, flag, value): void => {
      const path = toPath(fileName);
      const own = flags.getOrInsertComputed(path, () => new Set<FileFlag>());
      if (value) {
        own.add(flag);
        return;
      }
      own.delete(flag);
    },
  };
};

const createFileRegistry = (): FileRegistry => {
  const filesByName = new Map<string, Option.Option<SourceFile>>();
  const byPackage = new Map<string, SourceFile>();
  const resolvedModules = new Map<string, readonly ResolvedModuleEntry[]>();
  const defaultLibFiles: ProgramFile[] = [];
  const otherFiles: ProgramFile[] = [];
  return {
    ...createFlagStore(),
    lookup: (fileName) => Option.fromNullishOr(filesByName.get(toPath(fileName))),
    record: (request, file): void => {
      for (const [id, sourceFile] of Option.toArray(Option.all([request.packageId, file]))) {
        byPackage.set(packageIdToString(id), sourceFile);
      }
      filesByName.set(toPath(request.fileName), file);
    },
    include: (file, isDefaultLib): void => {
      if (isDefaultLib) {
        defaultLibFiles.push(file);
        return;
      }
      otherFiles.push(file);
    },
    fileForPackage: (packageId) =>
      Option.fromNullishOr(byPackage.get(packageIdToString(packageId))),
    recordResolutions: (fileName, entries): void => {
      resolvedModules.set(toPath(fileName), entries);
    },
    result: () => ({ files: [...defaultLibFiles, ...otherFiles], resolvedModules }),
  };
};

export const createProgramBuild: {
  (options: ProgramOptions): (host: ProgramHost) => ProgramBuild;
  (host: ProgramHost, options: ProgramOptions): ProgramBuild;
} = Fn.dual(DATA_FIRST_ARITY, (host: ProgramHost, options: ProgramOptions): ProgramBuild => ({
  host,
  options,
  registry: createFileRegistry(),
  depth: createDepthCounter(),
}));
