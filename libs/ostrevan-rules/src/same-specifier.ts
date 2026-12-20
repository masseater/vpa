import { defineRule } from "@r_masseater/ostrevan";
import type { Dependency, RuleFinding } from "@r_masseater/ostrevan";
import { Array as Arr, Effect, Predicate, Record as Rec, String as Str, pipe } from "effect";

import { exactIn } from "./exact-dependencies.ts";
import { ReasonsSchema, siblingOptions } from "./options.ts";

/** @hime5 ostrevan-rules.same-specifier.single */
const SINGLE = 1;

/** @internal */
export const groupByName = (
  dependencies: readonly Dependency[],
): readonly (readonly Dependency[])[] => Rec.values(Arr.groupBy(dependencies, ({ name }) => name));

const describe = (dependency: Dependency): string =>
  `${dependency.manifest} ${dependency.field} ${dependency.specifier}`;

/** @internal */
export const groupFindings =
  (problem: string) =>
  (group: readonly Dependency[]): readonly RuleFinding[] =>
    pipe(
      group,
      Arr.map((dependency) => {
        const others = pipe(
          group,
          Arr.filter((other) => other !== dependency),
          Arr.map(describe),
          Arr.join(", "),
        );
        return {
          file: dependency.manifest,
          message: `${dependency.field}.${dependency.name} is ${dependency.specifier}, and ${problem}: ${others}`,
        };
      }),
    );

const specifiersOf = (group: readonly Dependency[]): number =>
  pipe(
    group,
    Arr.map(({ specifier }) => specifier),
    Arr.dedupe,
    Arr.length,
  );

const isPeer = ({ field }: Dependency): boolean => field === "peerDependencies";

const isLinked = ({ specifier }: Dependency): boolean => Str.startsWith("workspace:")(specifier);

/** @hime5 ostrevan-rules.same-specifier.rule */
export const sameSpecifier = defineRule({
  meta: {
    description:
      "Requires every workspace to give a dependency the same specifier, except peers, workspace links and the dependencies that exact-dependencies pins.",
  },
  check: ({ dependencies, optionsOf }) =>
    siblingOptions(
      ReasonsSchema,
      {},
    )(optionsOf("exact-dependencies")).pipe(
      Effect.map((reasons) => {
        const isExact = exactIn(Arr.flatten(Rec.values(reasons)));
        return pipe(
          dependencies,
          Arr.filter(Predicate.not(isPeer)),
          Arr.filter(Predicate.not(isLinked)),
          Arr.filter(Predicate.not(isExact)),
          groupByName,
          Arr.filter((group) => specifiersOf(group) > SINGLE),
          Arr.flatMap(groupFindings("other workspaces give another specifier")),
        );
      }),
    ),
});
