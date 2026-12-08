import { Array as Arr, Option, Function as Fn } from "effect";
import type { SourceFile } from "tsrs/ast";

import { createProgram } from "./compiler-program.ts";
import type { CachedProgram, Program, ProgramSite } from "./compiler-program.ts";
import { toTsResolution } from "./host-resolutions.ts";
import type { ExtraOptions, HostWrapperCore, ModuleKindInfo, TsResolution } from "./host-types.ts";
import { toPath } from "./paths.ts";
import type { ProgramOptions, ResolvedModuleEntry } from "./program-build.ts";
import { modeKey } from "./resolution-cache.ts";
import { modeFromNumber } from "./resolution-mode-numbers.ts";
import type { ResolutionMode } from "./resolution-types.ts";

/**
 * Argument count at which the dual host wrapper is called data-first.
 * @hime5 vite-plus-adopt.compiler-host-wrapper.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Outcome of resolving one module specifier together with the trace lines it produced. */
export interface ModuleNameResolution {
  readonly resolution: TsResolution;
  readonly trace: readonly string[];
}

/** Positional arguments of the TypeScript-style resolveModuleName call the wrapper accepts. */
export type ResolveModuleNameArguments = readonly [
  moduleName: string,
  containingFile: string,
  resolutionMode?: number,
  noDtsResolution?: boolean,
];

/**
 * TypeScript-compatible compiler host surface that attw's upstream code calls, backed by the native
 * resolver core.
 */
export interface CompilerHostWrapper {
  readonly getCompilerOptions: () => Readonly<Record<string, number | boolean>>;
  readonly getSourceFile: (fileName: string) => SourceFile | undefined;
  readonly getSourceFileFromCache: (fileName: string) => SourceFile | undefined;
  readonly getModuleKindForFile: (fileName: string) => ModuleKindInfo | undefined;
  readonly resolveModuleName: (...args: ResolveModuleNameArguments) => ModuleNameResolution;
  readonly getTrace: (
    fileName: string,
    moduleSpecifier: string,
    resolutionMode: number | undefined,
  ) => readonly string[] | undefined;
  readonly createPrimaryProgram: (rootName: string) => Program;
  readonly createAuxiliaryProgram: (
    rootNames: readonly string[],
    extraOptions?: ExtraOptions,
  ) => Program;
  readonly getResolvedModule: (
    sourceFile: SourceFile,
    moduleName: string,
    resolutionMode: number | undefined,
  ) => TsResolution | undefined;
}

/** Store of the resolutions the primary program found, per file, specifier and mode. */
interface ResolvedModuleTable {
  readonly record: (fileName: string, entries: readonly ResolvedModuleEntry[]) => void;
  readonly lookup: (
    fileName: string,
    moduleName: string,
    mode: Option.Option<ResolutionMode>,
  ) => Option.Option<TsResolution>;
}

/** Returns a program for root names and options, reusing a cached one when it exists. */
type ProgramLookup = (rootNames: readonly string[], options: ProgramOptions) => CachedProgram;

/**
 * Programs kept alive at once before the least recently used one is disposed.
 * @hime5 vite-plus-adopt.compiler-host-wrapper.program-cache-size
 */
const PROGRAM_CACHE_SIZE = 2;

/**
 * Options of the primary program, which reads only TypeScript and resolves declaration files.
 * @hime5 vite-plus-adopt.compiler-host-wrapper.primary-options
 */
const PRIMARY_OPTIONS: ProgramOptions = { allowJs: false, noDtsResolution: false };

/**
 * Creates a small least-recently-used cache of programs keyed by root names and options, disposing
 * evicted ones.
 */
const createProgramCache = (site: Omit<ProgramSite, "options">): ProgramLookup => {
  const programs = new Map<string, CachedProgram>();
  return (rootNames, options) => {
    const key = Arr.join(
      [...rootNames, String(options.allowJs), String(options.noDtsResolution)],
      "\0",
    );
    const program = programs.get(key) ?? createProgram({ ...site, options }, rootNames);
    programs.delete(key);
    programs.set(key, program);
    for (const [staleKey, stale] of programs) {
      if (programs.size <= PROGRAM_CACHE_SIZE) {
        break;
      }
      programs.delete(staleKey);
      stale.dispose();
    }
    return program;
  };
};

/** Creates an empty table of resolved modules keyed by file path and specifier with mode. */
const createResolvedModuleTable = (): ResolvedModuleTable => {
  const byFile = new Map<string, Map<string, TsResolution>>();
  return {
    record: (fileName, entries): void => {
      const path = toPath(fileName);
      const own = byFile.getOrInsertComputed(path, () => new Map<string, TsResolution>());
      for (const entry of entries) {
        own.set(modeKey(entry.moduleName, entry.mode), toTsResolution(entry.resolution));
      }
    },
    lookup: (fileName, moduleName, mode) =>
      Option.fromNullishOr(byFile.get(toPath(fileName))).pipe(
        Option.flatMap((own) => Option.fromNullishOr(own.get(modeKey(moduleName, mode)))),
      ),
  };
};

/**
 * Program options for an auxiliary program, turning on JavaScript or no-declaration resolution only
 * when asked.
 */
const auxiliaryOptions = (extraOptions: ExtraOptions | undefined): ProgramOptions => {
  const extra = Option.fromNullishOr(extraOptions);
  return {
    allowJs: Option.exists(extra, (options) => options.allowJs === true),
    noDtsResolution: Option.exists(extra, (options) => options.noDtsResolution === true),
  };
};

/**
 * Adapts the resolver core to the positional resolveModuleName call, returning the resolution and
 * its trace.
 */
const resolveModuleNameWith =
  (core: HostWrapperCore) =>
  (
    ...[moduleName, containingFile, resolutionMode, noDtsResolution]: ResolveModuleNameArguments
  ): ModuleNameResolution => {
    const entry = core.resolve({
      moduleName,
      containingFile,
      mode: modeFromNumber(resolutionMode),
      noDtsResolution: noDtsResolution === true,
    });
    return { resolution: entry.resolution, trace: entry.trace };
  };

/**
 * Wraps the resolver core as a compiler host that creates and caches programs and remembers their
 * resolutions.
 */
export const wrapHost: {
  (site: Omit<ProgramSite, "core" | "options">): (core: HostWrapperCore) => CompilerHostWrapper;
  (core: HostWrapperCore, site: Omit<ProgramSite, "core" | "options">): CompilerHostWrapper;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (core: HostWrapperCore, site: Omit<ProgramSite, "core" | "options">): CompilerHostWrapper => {
    const getProgram = createProgramCache({ ...site, core });
    const resolvedModules = createResolvedModuleTable();
    return {
      getCompilerOptions: () => core.compilerOptions,
      getSourceFile: (fileName) => Option.getOrUndefined(core.getSourceFile(fileName)),
      getSourceFileFromCache: (fileName) =>
        Option.getOrUndefined(core.getSourceFileFromCache(fileName)),
      getModuleKindForFile: (fileName) =>
        Option.getOrUndefined(core.getModuleKindForFile(fileName)),
      resolveModuleName: resolveModuleNameWith(core),
      getTrace: (containingFile, moduleName, resolutionMode) =>
        Option.getOrUndefined(
          core.getTrace({
            moduleName,
            containingFile,
            mode: modeFromNumber(resolutionMode),
            noDtsResolution: false,
          }),
        ),
      createPrimaryProgram: (rootName): Program => {
        const created = getProgram([rootName], PRIMARY_OPTIONS);
        for (const [fileName, entries] of created.resolvedModules) {
          resolvedModules.record(fileName, entries);
        }
        return created.program;
      },
      createAuxiliaryProgram: (rootNames, extraOptions) =>
        getProgram(rootNames, auxiliaryOptions(extraOptions)).program,
      getResolvedModule: (sourceFile, moduleName, resolutionMode) =>
        Option.getOrUndefined(
          resolvedModules.lookup(sourceFile.fileName, moduleName, modeFromNumber(resolutionMode)),
        ),
    };
  },
);
