import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { Schema, String as Str } from "effect";

import { defineRule } from "#/linter.ts";

import { declaredEverywhere, inWorkspaces } from "./declared.ts";
import { comparing, reportingIn } from "./reporting.ts";

/** @hime5 vpa-treelint.same-specifier.workspace */
const WORKSPACE = "workspace:";

/** @hime5 vpa-treelint.same-specifier.single */
const SINGLE = 1;

/** @hime5 vpa-treelint.same-specifier.options */
const OptionsSchema = Schema.Struct({
  exactWorkspaces: Schema.String.pipe(Schema.Array, Schema.optionalKey),
});

/** @hime5 vpa-treelint.same-specifier.rule */
export const sameSpecifier = defineRule({
  meta: {
    description: "Every workspace gives the same specifier for a dependency",
    readsOtherFiles: true,
  },
  reads: "data",
  options: OptionsSchema,
  create: (context) => {
    const isExact = inWorkspaces(context.options.exactWorkspaces ?? []);
    return reportingIn(context, (own) =>
      comparing(
        {
          problem: "other workspaces give another specifier",
          isCompared: ({ section, specifier, manifest }) =>
            section !== DEPENDENCY_SECTION.peerDependencies &&
            !Str.startsWith(WORKSPACE)(specifier) &&
            !(section === DEPENDENCY_SECTION.dependencies && isExact(manifest)),
          disagree: (specifiers) => new Set(specifiers).size > SINGLE,
        },
        declaredEverywhere(context),
      )(own),
    );
  },
});
