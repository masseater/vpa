import { Option, Predicate, Array as Arr, pipe, Function as Fn } from "effect";
import { ModuleResolutionKind } from "tsrs/sync";

import { dual3 } from "#/dual.ts";
import type { ResolutionKind } from "#/typescript/resolution/index.ts";
import { mount } from "#/typescript/ts-api.ts";
import type { MountedFileSystem } from "#/typescript/ts-api.ts";

import { wrapHost } from "./compiler-host-wrapper.ts";
import type { CompilerHostWrapper } from "./compiler-host-wrapper.ts";
import { LIB_FILE_NAME } from "./host-types.ts";
import type { PackageFileSystem } from "./host-types.ts";
import { createHostWrapper } from "./host-wrapper.ts";

/** @hime5 vpa-attw.compiler-hosts.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa-attw.compiler-hosts.compiler-hosts */
export interface CompilerHosts {
  readonly node10: CompilerHostWrapper;
  readonly node16: CompilerHostWrapper;
  readonly bundler: CompilerHostWrapper;
  readonly findHostForFiles: (files: readonly string[]) => CompilerHostWrapper | undefined;
}

/** @hime5 vpa-attw.compiler-hosts.resolution-kinds-by-option */
const RESOLUTION_KINDS_BY_OPTION: ReadonlyMap<string, ResolutionKind> = new Map([
  ["Node10", "Node10"],
  ["Node16", "Node16"],
  ["NodeNext", "Node16"],
  ["Bundler", "Bundler"],
]);

const mountFileSystem = (fs: PackageFileSystem, minimalLib: string): MountedFileSystem =>
  mount({
    fileExists: (path) => path === LIB_FILE_NAME || fs.fileExists(path),
    directoryExists: (path) => fs.directoryExists(path),
    readFile: (path) => {
      if (path === LIB_FILE_NAME) {
        return Option.some(minimalLib);
      }
      return Option.fromNullishOr(fs.tryReadFile(path));
    },
    listFiles: () => [LIB_FILE_NAME, ...fs.listFiles()],
  });

export const createCompilerHostWrapperWith = dual3(
  (fs: PackageFileSystem, moduleResolution: number, minimalLib: string): CompilerHostWrapper => {
    const kind = Option.fromNullishOr(ModuleResolutionKind[moduleResolution]).pipe(
      Option.flatMapNullishOr((name) => RESOLUTION_KINDS_BY_OPTION.get(name)),
      Option.getOrUndefined,
    );
    if (Predicate.isUndefined(kind)) {
      throw new TypeError(`Unsupported module resolution kind: ${String(moduleResolution)}`);
    }
    return wrapHost(createHostWrapper({ fs, kind, minimalLib }), {
      mounted: mountFileSystem(fs, minimalLib),
    });
  },
);

const holdsAll =
  (files: readonly string[]) =>
  (host: CompilerHostWrapper): boolean =>
    pipe(
      files,
      Arr.every((file) => Predicate.isNotUndefined(host.getSourceFileFromCache(file))),
    );

export const createCompilerHostsWith: {
  (minimalLib: string): (fs: PackageFileSystem) => CompilerHosts;
  (fs: PackageFileSystem, minimalLib: string): CompilerHosts;
} = Fn.dual(DATA_FIRST_ARITY, (fs: PackageFileSystem, minimalLib: string): CompilerHosts => {
  const mounted = mountFileSystem(fs, minimalLib);
  const create = (kind: ResolutionKind): CompilerHostWrapper =>
    wrapHost(createHostWrapper({ fs, kind, minimalLib }), { mounted });
  const node10 = create("Node10");
  const node16 = create("Node16");
  const bundler = create("Bundler");
  return {
    node10,
    node16,
    bundler,
    findHostForFiles: (files) =>
      Option.getOrUndefined(Arr.findFirst([node10, node16, bundler], holdsAll(files))),
  };
});
