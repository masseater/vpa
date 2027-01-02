import { Option, Array as Arr, pipe } from "effect";
import type { Checker, Project } from "tsrs/sync";

import { sharedApi } from "#/upstream-modules/typescript/ts-api.ts";

/** @hime5 vpa-attw.checker-session.checker-program */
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

/** @hime5 vpa-attw.checker-session.checker-session */
export interface CheckerSession {
  readonly checker: Checker;
  readonly project: Project;
  readonly mountPath: string;
  readonly dispose: () => void;
}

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
