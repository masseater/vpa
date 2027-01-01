import { Array as Arr, pipe } from "effect";

import type { RuleContext, Visitors } from "#/run-rules/index.ts";
import type { DataTree } from "#/tree/index.ts";

import { declaredIn, isWorkspaceManifest } from "./declared.ts";
import type { Dependency } from "./declared.ts";

/** @hime5 vpa-treelint.reporting.problem */
export interface Problem {
  readonly dependency: Dependency;
  readonly message: string;
}

export const reportingIn = (
  context: RuleContext<DataTree, unknown>,
  problemsOf: (own: readonly Dependency[]) => readonly Problem[],
): Visitors<DataTree> => {
  if (isWorkspaceManifest(context)) {
    return {
      document: (): void => {
        for (const { dependency, message } of problemsOf(declaredIn(context))) {
          context.report({ node: dependency.node, message });
        }
      },
    };
  }
  return {};
};

/** @hime5 vpa-treelint.reporting.comparison */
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
