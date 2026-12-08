import { MutableRef, Option, Function as Fn } from "effect";

import type { TypeCheckerFacade } from "./checker.ts";
import { openChecker } from "./compiler-checker.ts";
import { LIB_FILE_NAME } from "./host-types.ts";
import type { HostWrapperCore } from "./host-types.ts";
import type { ProgramFile, ProgramFiles, ProgramOptions } from "./program-build.ts";
import { createProgramFiles } from "./program.ts";
import type { MountedFileSystem } from "./ts-api.ts";

/**
 * Argument count at which the dual program constructor is called with the site first instead of
 * curried.
 * @hime5 vite-plus-adopt.compiler-program.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Subset of the TypeScript Program API that rules use: its source files and a type checker. */
export interface Program {
  readonly getSourceFiles: () => readonly ProgramFile[];
  readonly getTypeChecker: () => TypeCheckerFacade;
}

/** Host, mounted file system and options a program is created from. */
export interface ProgramSite {
  readonly core: HostWrapperCore;
  readonly mounted: MountedFileSystem;
  readonly options: ProgramOptions;
}

/** A created program with its module resolutions and a way to release its checker. */
export interface CachedProgram {
  readonly program: Program;
  readonly resolvedModules: ProgramFiles["resolvedModules"];
  readonly dispose: () => void;
}

/** Collects the files of a program from root names through the site's host. */
const buildProgramFiles = (site: ProgramSite, rootNames: readonly string[]): ProgramFiles =>
  createProgramFiles(rootNames, site.options, {
    modeOptions: site.core.modeOptions,
    defaultLibFileName: LIB_FILE_NAME,
    getSourceFile: site.core.getSourceFile,
    resolveModuleName: (request) => site.core.resolve(request).result,
    resolveTypeReference: site.core.resolveTypeReference,
    packageJsonScopeFor: site.core.packageJsonScopeFor,
  });

/** Creates a program whose type checker opens on first use and is closed by dispose. */
export const createProgram: {
  (rootNames: readonly string[]): (site: ProgramSite) => CachedProgram;
  (site: ProgramSite, rootNames: readonly string[]): CachedProgram;
} = Fn.dual(DATA_FIRST_ARITY, (site: ProgramSite, rootNames: readonly string[]): CachedProgram => {
  const programFiles = buildProgramFiles(site, rootNames);
  const checkerSite = { core: site.core, mountRoot: site.mounted.root, options: site.options };
  const checker = MutableRef.make(Option.none<TypeCheckerFacade>());
  const openCheckerOnce = (): TypeCheckerFacade =>
    checker.pipe(
      MutableRef.get,
      Option.getOrElse(() => {
        const created = openChecker(checkerSite, programFiles.files, rootNames);
        MutableRef.set(checker, Option.some(created));
        return created;
      }),
    );
  return {
    program: { getSourceFiles: () => programFiles.files, getTypeChecker: openCheckerOnce },
    resolvedModules: programFiles.resolvedModules,
    dispose: (): void => {
      for (const created of checker.pipe(MutableRef.get, Option.toArray)) {
        created.dispose();
      }
    },
  };
});
