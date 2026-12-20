import { defineRule } from "@r_masseater/ostrevan";
import type { Dependency, RuleFinding } from "@r_masseater/ostrevan";
import { Array as Arr, Effect, Predicate, Record as Rec, pipe } from "effect";
import { valid } from "semver";

import { ReasonsSchema, decodedOptions } from "./options.ts";
import { inWorkspaces } from "./workspaces.ts";

/** @internal */
export const exactIn =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    dependency.field === "dependencies" && inWorkspaces(globs)(dependency);

const notExactBy =
  (dependencies: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly RuleFinding[] =>
    pipe(
      dependencies,
      Arr.filter(exactIn(globs)),
      Arr.filter((dependency) => Predicate.isNull(valid(dependency.specifier))),
      Arr.map((dependency) => ({
        file: dependency.manifest,
        message: `dependencies.${dependency.name} must be an exact version: ${reason}`,
      })),
    );

/** @hime5 ostrevan-rules.exact-dependencies.rule */
export const exactDependencies = defineRule({
  meta: {
    description: "Requires exact versions in the dependencies of the workspaces it lists.",
  },
  check: ({ dependencies, options }) =>
    decodedOptions(ReasonsSchema)(options).pipe(
      Effect.map((reasons) => pipe(Rec.toEntries(reasons), Arr.flatMap(notExactBy(dependencies)))),
    ),
});
