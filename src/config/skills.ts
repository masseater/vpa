import { Schema } from "effect";

/** GitHub owner and repository that skills are installed from. */
const Repository = Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*\/[\w.-]+$/u));

/** Relative path to a folder in the repository that skills are installed from. */
const LocalDirectory = Schema.String.check(Schema.isPattern(/^\.\/[\w.-]+(?:\/[\w.-]+)*$/u));

/** Full Git commit hash that pins a remote skill source. */
const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u));

/** Kebab-case identifier of one skill. */
const SkillName = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u));

/** Every skill of a source, or a non-empty list of the ones to install. */
const Selection = Schema.Union([Schema.Literal("all"), Schema.NonEmptyArray(SkillName)]);

/** Several folders of a source that hold skills. */
const Roots = Schema.NonEmptyArray(Schema.String);

/** One folder or several folders of a source that hold skills. */
const Root = Schema.Union([Schema.String, Roots]);

/** Settings of a skill source on GitHub: pinned commit, folders and chosen skills. */
export const RemoteSkillSourceSchema = Schema.Struct({
  commit: Commit,
  root: Schema.optional(Root),
  skills: Selection,
});

/** Settings of a skill source in the repository itself: the chosen skills. */
export const LocalSkillSourceSchema = Schema.Struct({ skills: Selection });

/** Decoded settings of a skill source on GitHub. */
export type RemoteSkillSource = typeof RemoteSkillSourceSchema.Type;

/** Decoded choice of which skills to install from a source. */
export type SkillSelection = typeof Selection.Type;

/** Config section mapping each skill source, on GitHub or local, to its settings. */
export const SkillsSectionSchema = Schema.Record(
  Schema.Union([Repository, LocalDirectory]),
  Schema.Union([RemoteSkillSourceSchema, LocalSkillSourceSchema]),
);

/** Skills section as written in vite.config.ts. */
export type SkillsSection = typeof SkillsSectionSchema.Encoded;
