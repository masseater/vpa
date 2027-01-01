import { DEPENDENCY_SECTIONS } from "@r_masseater/glossary";
import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Predicate, Record as Rec, Schema, pipe } from "effect";

import { defineRule } from "#/linter.ts";

import { inWorkspaces } from "./declared.ts";
import type { Dependency } from "./declared.ts";
import { reportingIn } from "./reporting.ts";
import type { Problem } from "./reporting.ts";

/** @hime5 vpa-treelint.banned.globs */
const GlobsSchema = Schema.Array(Schema.String);

/** @hime5 vpa-treelint.banned.sections */
const SectionsSchema = Schema.Literals(DEPENDENCY_SECTIONS).pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-treelint.banned.allowed */
const AllowedSchema = Schema.Struct({
  workspaces: GlobsSchema,
  dependencies: GlobsSchema,
  fields: SectionsSchema,
  beside: GlobsSchema.pipe(Schema.optionalKey),
});

/** @hime5 vpa-treelint.banned.options */
const OptionsSchema = Schema.Struct({
  dependencies: Schema.Record(Schema.String, GlobsSchema),
  allowed: Schema.optionalKey(Schema.Record(Schema.String, AllowedSchema)),
});

const allowedAmong =
  (own: readonly Dependency[]) =>
  ({
    workspaces,
    dependencies,
    fields = DEPENDENCY_SECTIONS,
    beside,
  }: typeof AllowedSchema.Type): Predicate.Predicate<Dependency> => {
    const isInWorkspace = inWorkspaces(workspaces);
    const isNamed = selects(dependencies);
    const isBeside = pipe(
      Option.fromNullishOr(beside),
      Option.match({
        onNone: () => true,
        onSome: (globs) => {
          const isCompanion = selects(globs);
          return pipe(
            own,
            Arr.some(({ name }) => isCompanion(name)),
          );
        },
      }),
    );
    return ({ manifest, name, section }) =>
      isBeside && isInWorkspace(manifest) && isNamed(name) && Arr.contains(fields, section);
  };

const bannedAmong =
  (checked: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly Problem[] => {
    const isBanned = selects(globs);
    return pipe(
      checked,
      Arr.filter(({ name }) => isBanned(name)),
      Arr.map((dependency) => ({
        dependency,
        message: `${dependency.section}.${dependency.name} is banned: ${reason}`,
      })),
    );
  };

/** @hime5 vpa-treelint.banned.rule */
export const banned = defineRule({
  meta: {
    description: "A workspace does not depend on a banned package",
    readsOtherFiles: true,
  },
  reads: "data",
  options: OptionsSchema,
  create: (context) =>
    reportingIn(context, (own) => {
      const { dependencies, allowed = {} } = context.options;
      const permits = pipe(Rec.values(allowed), Arr.map(allowedAmong(own)));
      const isAllowed = Predicate.some(permits);
      const checked = pipe(own, Arr.filter(Predicate.not(isAllowed)));
      return pipe(Rec.toEntries(dependencies), Arr.flatMap(bannedAmong(checked)));
    }),
});
