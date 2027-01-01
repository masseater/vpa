import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { Array as Arr, Option, Record as Rec, Schema, pipe } from "effect";
import { valid } from "semver";

import { defineRule } from "#/linter.ts";

import { inWorkspaces } from "./declared.ts";
import type { Dependency } from "./declared.ts";
import { reportingIn } from "./reporting.ts";
import type { Problem } from "./reporting.ts";

/** @hime5 vpa-treelint.exact.options */
const OptionsSchema = Schema.Struct({
  workspaces: Schema.Record(Schema.String, Schema.Array(Schema.String)),
});

const isLoose = ({ section, specifier }: Dependency): boolean =>
  section === DEPENDENCY_SECTION.dependencies &&
  pipe(Option.fromNullishOr(valid(specifier)), Option.isNone);

const looseAmong =
  (own: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly Problem[] => {
    const isChecked = inWorkspaces(globs);
    return pipe(
      own,
      Arr.filter(({ manifest }) => isChecked(manifest)),
      Arr.filter(isLoose),
      Arr.map((dependency) => ({
        dependency,
        message: `dependencies.${dependency.name} must be an exact version: ${reason}`,
      })),
    );
  };

/** @hime5 vpa-treelint.exact.rule */
export const exact = defineRule({
  meta: {
    description: "The dependencies of the chosen workspaces are exact versions",
    readsOtherFiles: true,
  },
  reads: "data",
  options: OptionsSchema,
  create: (context) =>
    reportingIn(context, (own) =>
      pipe(Rec.toEntries(context.options.workspaces), Arr.flatMap(looseAmong(own))),
    ),
});
