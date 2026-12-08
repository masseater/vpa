import { Option, Array as Arr, pipe } from "effect";
import type { Checker, Project } from "tsrs/sync";

import { sharedApi } from "./ts-api.ts";

/**
 * What a type-checked program is built from: its mounted root, entry files, compiler options and
 * the module resolver to use.
 */
export interface CheckerProgram {
  readonly mountPath: string;
  readonly rootNames: readonly string[];
  readonly compilerOptions: Readonly<Record<string, unknown>>;
  readonly resolve: (
    moduleName: string,
    containingDirectory: string,
    mode: number | undefined,
  ) => Option.Option<{ readonly resolvedFileName: string }>;
}

/** An open type-checking program on the shared server, with a way to release it. */
export interface CheckerSession {
  readonly checker: Checker;
  readonly project: Project;
  readonly mountPath: string;
  readonly dispose: () => void;
}

/**
 * Creates a program on the shared TypeScript server that resolves modules through the given
 * resolver and returns its checker.
 */
export const openCheckerSession = (program: CheckerProgram): CheckerSession => {
  const api = sharedApi();
  const moduleResolver = api.createModuleResolver(program.compilerOptions, {
    resolveModuleName: (moduleName, containingDirectory, mode) =>
      Option.getOrUndefined(program.resolve(moduleName, containingDirectory, mode)),
  });
  const snapshot = api.createSnapshot({
    createPrograms: [
      {
        rootFiles: pipe(
          program.rootNames,
          Arr.map((name) => `${program.mountPath}${name}`),
        ),
        compilerOptions: program.compilerOptions,
        options: { moduleResolver },
      },
    ],
  });
  const [created] = snapshot.operation.createdPrograms;
  const project = created.getProject();
  return {
    checker: project.checker,
    project,
    mountPath: program.mountPath,
    dispose: (): void => {
      snapshot.dispose();
      moduleResolver.dispose();
    },
  };
};
