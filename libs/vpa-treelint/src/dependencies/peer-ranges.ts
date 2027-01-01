import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { Array as Arr, Option, pipe } from "effect";
import { intersects, validRange } from "semver";

import { defineRule } from "#/linter.ts";

import { declaredEverywhere } from "./declared.ts";
import { comparing, reportingIn } from "./reporting.ts";

const isDisjoint = (ranges: readonly string[]): boolean =>
  pipe(
    ranges,
    Arr.some((left) =>
      pipe(
        ranges,
        Arr.some((right) => !intersects(left, right)),
      ),
    ),
  );

/** @hime5 vpa-treelint.peer-ranges.rule */
export const peerRanges = defineRule({
  meta: {
    description: "The peer ranges that workspaces give for one package intersect",
    readsOtherFiles: true,
  },
  reads: "data",
  create: (context) =>
    reportingIn(context, (own) =>
      comparing(
        {
          problem: "the peer ranges do not intersect with",
          isCompared: ({ section, specifier }) =>
            section === DEPENDENCY_SECTION.peerDependencies &&
            pipe(Option.fromNullishOr(validRange(specifier)), Option.isSome),
          disagree: isDisjoint,
        },
        declaredEverywhere(context),
      )(own),
    ),
});
