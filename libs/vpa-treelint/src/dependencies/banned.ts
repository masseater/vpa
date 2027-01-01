import { DEPENDENCY_SECTIONS } from "@r_masseater/glossary";
import { selects } from "@r_masseater/quinvaro/glob";
import { defineRule } from "@r_masseater/vpa-lintframe/tree";
import { Array as Arr, Option, Record as Rec, Schema, pipe } from "effect";

import { json, yaml } from "#/tree/index.ts";

import type { Dependency } from "./declared.ts";
import { reportingIn } from "./reporting.ts";
import type { Problem } from "./reporting.ts";

/** @hime5 vpa-treelint.banned.globs */
const GlobsSchema = Schema.Array(Schema.String);

/** @hime5 vpa-treelint.banned.sections */
const SectionsSchema = Schema.Literals(DEPENDENCY_SECTIONS).pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-treelint.banned.ban */
const BanSchema = Schema.Struct({
  packages: GlobsSchema,
  fields: SectionsSchema,
  unlessBeside: GlobsSchema.pipe(Schema.optionalKey),
});

/** @hime5 vpa-treelint.banned.options */
const OptionsSchema = Schema.Struct({ bans: Schema.Record(Schema.String, BanSchema) });

const isBeside =
  (own: readonly Dependency[]) =>
  (globs: readonly string[]): boolean => {
    const isCompanion = selects(globs);
    return pipe(
      own,
      Arr.some(({ name }) => isCompanion(name)),
    );
  };

const bannedAmong =
  (own: readonly Dependency[]) =>
  ([reason, { packages, fields = DEPENDENCY_SECTIONS, unlessBeside }]: readonly [
    string,
    typeof BanSchema.Type,
  ]): readonly Problem[] => {
    if (pipe(Option.fromNullishOr(unlessBeside), Option.exists(isBeside(own)))) {
      return [];
    }
    const isBanned = selects(packages);
    return pipe(
      own,
      Arr.filter(({ name, section }) => isBanned(name) && Arr.contains(fields, section)),
      Arr.map((dependency) => ({
        dependency,
        message: `${dependency.section}.${dependency.name} is banned: ${reason}`,
      })),
    );
  };

/**
 * @hime5 vpa-treelint.banned.rule
 */
export const banned: ReturnType<typeof defineRule> = defineRule({
  meta: {
    description: "A workspace does not depend on a banned package",
    readsOtherFiles: true,
  },
  language: [json(), yaml()],
  options: OptionsSchema,
  createOnce: (context) =>
    reportingIn(context, (own) =>
      pipe(Rec.toEntries(context.options.bans), Arr.flatMap(bannedAmong(own))),
    ),
});
