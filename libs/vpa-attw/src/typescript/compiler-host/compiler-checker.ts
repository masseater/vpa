import { Option, Array as Arr, String as Str, pipe } from "effect";

import { bindSourceFile } from "#/typescript/binder/index.ts";
import type { CheckerProgram, TypeCheckerFacade } from "#/typescript/checker/index.ts";
import { createTypeChecker } from "#/typescript/checker/index.ts";
import { dual3 } from "#/typescript/dual.ts";
import { toPath } from "#/typescript/paths/index.ts";
import type { ProgramFile, ProgramOptions } from "#/typescript/program/index.ts";
import { modeFromNumber } from "#/typescript/resolution/index.ts";
import { resolveInDirectory } from "#/typescript/resolver/index.ts";

import type { HostWrapperCore } from "./host-types.ts";

/** @hime5 vpa-attw.compiler-checker.checker-site */
export interface CheckerSite {
  readonly core: HostWrapperCore;
  readonly mountRoot: string;
  readonly options: ProgramOptions;
}

const checkerOptions = (core: HostWrapperCore): CheckerProgram["compilerOptions"] => ({
  module: core.compilerOptions["module"],
  moduleResolution: core.compilerOptions["moduleResolution"],
  noLib: true,
  allowJs: true,
  resolveJsonModule: true,
  types: [],
});

const relativeDirectory = (site: CheckerSite, directory: string): string => {
  const relative = Str.slice(site.mountRoot.length)(directory);
  if (relative === "") {
    return "/";
  }
  return relative;
};

const checkerResolver =
  (site: CheckerSite, isProgramFile: (path: string) => boolean): CheckerProgram["resolve"] =>
  (moduleName, containingDirectory, mode) =>
    Option.liftPredicate(containingDirectory, (directory) =>
      Str.startsWith(site.mountRoot)(directory),
    ).pipe(
      Option.flatMap(
        (directory) =>
          resolveInDirectory(
            {
              moduleName,
              containingDirectory: relativeDirectory(site, directory),
              options: {
                moduleResolution: site.core.kind,
                noDtsResolution: site.options.noDtsResolution,
              },
              mode: modeFromNumber(mode),
            },
            { host: site.core.resolverHost, trace: Option.none(), cache: Option.none() },
          ).resolvedModule,
      ),
      Option.filter((module) => isProgramFile(toPath(module.resolvedFileName))),
      Option.map((module) => ({ resolvedFileName: `${site.mountRoot}${module.resolvedFileName}` })),
    );

export const openChecker = dual3(
  (
    site: CheckerSite,
    files: readonly ProgramFile[],
    rootNames: readonly string[],
  ): TypeCheckerFacade => {
    for (const file of files) {
      bindSourceFile(file.sourceFile);
    }
    const fileNames = pipe(
      files,
      Arr.map((file) => file.fileName),
    );
    const filePaths = new Set(
      pipe(
        fileNames,
        Arr.map((name) => toPath(name)),
      ),
    );
    return createTypeChecker({
      mountPath: site.mountRoot,
      rootNames: [...new Set([...fileNames, ...rootNames])],
      compilerOptions: checkerOptions(site.core),
      resolve: checkerResolver(site, (path) => filePaths.has(path)),
    });
  },
);
