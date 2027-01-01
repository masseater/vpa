import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { once } from "@r_masseater/quinvaro";
import { defineRule } from "@r_masseater/vpa-lintframe/tree";
import { Array as Arr, Option, pipe } from "effect";
import { intersects, validRange } from "semver";

import { json, yaml } from "#/tree/index.ts";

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

/**
 * @hime5 vpa-treelint.peer-ranges.rule
 */
export const peerRanges: ReturnType<typeof defineRule> = defineRule({
  meta: {
    description: "The peer ranges that workspaces give for one package intersect",
    readsOtherFiles: true,
  },
  language: [json(), yaml()],
  createOnce: (context) => {
    const everywhere = once(() => declaredEverywhere(context));
    return reportingIn(context, (own) =>
      comparing(
        {
          problem: "the peer ranges do not intersect with",
          isCompared: ({ section, specifier }) =>
            section === DEPENDENCY_SECTION.peerDependencies &&
            pipe(Option.fromNullishOr(validRange(specifier)), Option.isSome),
          disagree: isDisjoint,
        },
        everywhere(),
      )(own),
    );
  },
});
