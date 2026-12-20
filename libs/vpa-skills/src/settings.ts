import { Schema } from "effect";

/** @hime5 vpa-skills.settings.repository */
const Repository = Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*\/[\w.-]+$/u));

/** @hime5 vpa-skills.settings.local-directory */
const LocalDirectory = Schema.String.check(Schema.isPattern(/^\.\/[\w.-]+(?:\/[\w.-]+)*$/u));

/** @hime5 vpa-skills.settings.commit */
const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u));

/** @hime5 vpa-skills.settings.skill-name */
const SkillName = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u));

/** @hime5 vpa-skills.settings.selection */
const Selection = Schema.Union([Schema.Literal("all"), Schema.NonEmptyArray(SkillName)]);

/** @hime5 vpa-skills.settings.roots */
const Roots = Schema.NonEmptyArray(Schema.String);

/** @hime5 vpa-skills.settings.root */
const Root = Schema.Union([Schema.String, Roots]);

/** @hime5 vpa-skills.settings.remote-skill-source */
export const RemoteSkillSourceSchema = Schema.Struct({
  commit: Commit,
  root: Schema.optional(Root),
  skills: Selection,
});

/** @hime5 vpa-skills.settings.local-skill-source */
export const LocalSkillSource = Schema.Struct({ skills: Selection });

export type RemoteSkillSource = typeof RemoteSkillSourceSchema.Type;

export type SkillSelection = typeof Selection.Type;

/** @hime5 vpa-skills.settings.settings */
export const SettingsSchema = Schema.Record(
  Schema.Union([Repository, LocalDirectory]),
  Schema.Union([RemoteSkillSourceSchema, LocalSkillSource]),
);

export type Settings = typeof SettingsSchema.Type;

declare module "vite" {
  interface UserConfig {
    readonly skills?: typeof SettingsSchema.Encoded;
  }
}
