import { Schema } from "effect";

/** @hime5 vite-plus-adopt.skills.repository */
const Repository = Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*\/[\w.-]+$/u));

/** @hime5 vite-plus-adopt.skills.local-directory */
const LocalDirectory = Schema.String.check(Schema.isPattern(/^\.\/[\w.-]+(?:\/[\w.-]+)*$/u));

/** @hime5 vite-plus-adopt.skills.commit */
const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u));

/** @hime5 vite-plus-adopt.skills.skill-name */
const SkillName = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u));

/** @hime5 vite-plus-adopt.skills.selection */
const Selection = Schema.Union([Schema.Literal("all"), Schema.NonEmptyArray(SkillName)]);

/** @hime5 vite-plus-adopt.skills.roots */
const Roots = Schema.NonEmptyArray(Schema.String);

/** @hime5 vite-plus-adopt.skills.root */
const Root = Schema.Union([Schema.String, Roots]);

/** @hime5 vite-plus-adopt.skills.remote-skill-source-schema */
export const RemoteSkillSourceSchema = Schema.Struct({
  commit: Commit,
  root: Schema.optional(Root),
  skills: Selection,
});

/** @hime5 vite-plus-adopt.skills.local-skill-source-schema */
export const LocalSkillSourceSchema = Schema.Struct({ skills: Selection });

export type RemoteSkillSource = typeof RemoteSkillSourceSchema.Type;

export type SkillSelection = typeof Selection.Type;

/** @hime5 vite-plus-adopt.skills.section-schema */
export const SkillsSectionSchema = Schema.Record(
  Schema.Union([Repository, LocalDirectory]),
  Schema.Union([RemoteSkillSourceSchema, LocalSkillSourceSchema]),
);

export type SkillsSection = typeof SkillsSectionSchema.Encoded;
