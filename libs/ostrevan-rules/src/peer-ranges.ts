import { defineRule } from "@r_masseater/ostrevan";
import type { Dependency, RuleFinding } from "@r_masseater/ostrevan";
import { Array as Arr, Effect, Predicate, pipe } from "effect";
import { intersects, validRange } from "semver";

import { groupByName, groupFindings } from "./same-specifier.ts";

const isDisjoint = (ranges: readonly Dependency[]): boolean =>
  pipe(
    ranges,
    Arr.some((left) =>
      pipe(
        ranges,
        Arr.some((right) => !intersects(left.specifier, right.specifier)),
      ),
    ),
  );

const isRange = ({ specifier }: Dependency): boolean => Predicate.isNotNull(validRange(specifier));

const disjointPeers = (dependencies: readonly Dependency[]): readonly RuleFinding[] =>
  pipe(
    dependencies,
    Arr.filter(({ field }) => field === "peerDependencies"),
    Arr.filter(isRange),
    groupByName,
    Arr.filter(isDisjoint),
    Arr.flatMap(groupFindings("the peer ranges do not intersect with")),
  );

/** @hime5 ostrevan-rules.peer-ranges.rule */
export const peerRanges = defineRule({
  meta: {
    description: "Requires the peer ranges that workspaces give one dependency to meet.",
  },
  check: ({ dependencies }) => Effect.succeed(disjointPeers(dependencies)),
});
