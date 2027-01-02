import { Array as Arr, pipe } from "effect";

import type { DataContext } from "#/readers/index.ts";

import { declaredIn, isWorkspaceManifest } from "./declared.ts";
import type { Dependency } from "./declared.ts";

/** @hime5 vpa-lintframe.treelint.reporting.problem */
export interface Problem {
  readonly dependency: Dependency;
  readonly message: string;
}

/** @hime5 vpa-lintframe.treelint.reporting.reporting */
interface Reporting {
  readonly before: () => boolean;
  readonly document: () => void;
}

export const reportingIn = (
  context: DataContext,
  problemsOf: (own: readonly Dependency[]) => readonly Problem[],
): Reporting => ({
  before: () => isWorkspaceManifest(context),
  document: (): void => {
    for (const { dependency, message } of problemsOf(declaredIn(context))) {
      context.report({ node: dependency.node, message });
    }
  },
});

/** @hime5 vpa-lintframe.treelint.reporting.comparison */
export interface Comparison {
  readonly problem: string;
  readonly isCompared: (dependency: Dependency) => boolean;
  readonly disagree: (specifiers: readonly string[]) => boolean;
}

const describe = ({ manifest, section, specifier }: Dependency): string =>
  `${manifest} ${section} ${specifier}`;

const isSame =
  (left: Dependency) =>
  (right: Dependency): boolean =>
    left.manifest === right.manifest && left.section === right.section;

export const comparing =
  ({ problem, isCompared, disagree }: Comparison, everywhere: readonly Dependency[]) =>
  (own: readonly Dependency[]): readonly Problem[] => {
    const byName = Map.groupBy(pipe(everywhere, Arr.filter(isCompared)), ({ name }) => name);
    return pipe(
      own,
      Arr.filter(isCompared),
      Arr.map((dependency) => ({ dependency, group: byName.get(dependency.name) ?? [] })),
      Arr.filter(({ group }) =>
        pipe(
          group,
          Arr.map(({ specifier }) => specifier),
          disagree,
        ),
      ),
      Arr.map(({ dependency, group }) => {
        const isOwn = isSame(dependency);
        const others = pipe(
          group,
          Arr.filter((other) => !isOwn(other)),
          Arr.map(describe),
          Arr.join(", "),
        );
        const { section, name, specifier } = dependency;
        return {
          dependency,
          message: `${section}.${name} is ${specifier}, and ${problem}: ${others}`,
        };
      }),
    );
  };
