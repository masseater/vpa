import { defineRule } from "@r_masseater/ostrevan";
import type { Dependency, RuleFinding } from "@r_masseater/ostrevan";
import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";

import { AllowedSchema, ReasonsSchema, decodedOptions, siblingOptions } from "./options.ts";
import type { Allowance } from "./options.ts";
import { inWorkspaces } from "./workspaces.ts";

const inFields =
  (fields: Allowance["fields"]) =>
  (dependency: Dependency): boolean =>
    Option.match(Option.fromUndefinedOr(fields), {
      onNone: () => true,
      onSome: (names) => Arr.contains(names, dependency.field),
    });

const allowedBy =
  (dependency: Dependency) =>
  ({ workspaces, dependencies, fields }: Allowance): boolean =>
    inWorkspaces(workspaces)(dependency) &&
    selects(dependencies)(dependency.name) &&
    inFields(fields)(dependency);

const bannedBy =
  (dependencies: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly RuleFinding[] =>
    pipe(
      dependencies,
      Arr.filter((dependency) => selects(globs)(dependency.name)),
      Arr.map((dependency) => ({
        file: dependency.manifest,
        message: `${dependency.field}.${dependency.name} is banned: ${reason}`,
      })),
    );

/** @hime5 ostrevan-rules.banned.rule */
export const banned = defineRule({
  meta: {
    description:
      "Reports a dependency whose name matches a banned glob, unless allowed lets its workspace declare it.",
  },
  check: ({ dependencies, options, optionsOf }) =>
    Effect.gen(function* checkBanned() {
      const reasons = yield* decodedOptions(ReasonsSchema)(options);
      const allowances = yield* siblingOptions(AllowedSchema, {})(optionsOf("allowed"));
      const isAllowed = (dependency: Dependency): boolean =>
        pipe(Rec.values(allowances), Arr.some(allowedBy(dependency)));
      const checked = pipe(dependencies, Arr.filter(Predicate.not(isAllowed)));
      return pipe(Rec.toEntries(reasons), Arr.flatMap(bannedBy(checked)));
    }),
});
