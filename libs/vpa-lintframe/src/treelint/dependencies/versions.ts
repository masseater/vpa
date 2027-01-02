import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { once } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { valid } from "semver";

import { json, yaml } from "#/readers/index.ts";
import { defineRule } from "#/tree.ts";

import { declaredEverywhere, inWorkspaces } from "./declared.ts";
import type { Dependency } from "./declared.ts";
import { comparing, reportingIn } from "./reporting.ts";
import type { Problem } from "./reporting.ts";

/** @hime5 vpa-lintframe.treelint.versions.workspace */
const WORKSPACE = "workspace:";

/** @hime5 vpa-lintframe.treelint.versions.agreed-count */
const AGREED_COUNT = 1;

/** @hime5 vpa-lintframe.treelint.versions.exact */
const ExactSchema = Schema.Record(Schema.String, Schema.Array(Schema.String));

/** @hime5 vpa-lintframe.treelint.versions.options */
const OptionsSchema = Schema.Struct({ exact: ExactSchema.pipe(Schema.optionalKey) });

const exactIn = (globs: readonly string[]): Predicate.Predicate<Dependency> => {
  const isChosen = inWorkspaces(globs);
  return ({ manifest, section }) =>
    section === DEPENDENCY_SECTION.dependencies && isChosen(manifest);
};

const looseAmong =
  (own: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly Problem[] =>
    pipe(
      own,
      Arr.filter(exactIn(globs)),
      Arr.filter(({ specifier }) => pipe(Option.fromNullishOr(valid(specifier)), Option.isNone)),
      Arr.map((dependency) => ({
        dependency,
        message: `dependencies.${dependency.name} must be an exact version: ${reason}`,
      })),
    );

/**
 * @hime5 vpa-lintframe.treelint.versions.rule
 * @stability experimental
 */
export const versions: ReturnType<typeof defineRule> = defineRule({
  meta: {
    description:
      "The chosen workspaces pin their dependencies, and all others give one specifier for a package",
    readsOtherFiles: true,
  },
  language: [json(), yaml()],
  options: OptionsSchema,
  createOnce: (context) => {
    const { exact = {} } = context.options;
    const everywhere = once(() => declaredEverywhere(context));
    const isExact = Predicate.some(pipe(Rec.values(exact), Arr.map(exactIn)));
    return reportingIn(context, (own) => [
      ...pipe(Rec.toEntries(exact), Arr.flatMap(looseAmong(own))),
      ...comparing(
        {
          problem: "other workspaces give another specifier",
          isCompared: (dependency) =>
            dependency.section !== DEPENDENCY_SECTION.peerDependencies &&
            !Str.startsWith(WORKSPACE)(dependency.specifier) &&
            !isExact(dependency),
          disagree: (specifiers) => new Set(specifiers).size > AGREED_COUNT,
        },
        everywhere(),
      )(own),
    ]);
  },
});
