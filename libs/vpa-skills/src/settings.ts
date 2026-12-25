import { Schema } from "effect";

/** @hime5 vpa-skills.settings.repository */
const Repository = Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*\/[\w.-]+$/u));

/** @hime5 vpa-skills.settings.commit */
const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u));

/** @hime5 vpa-skills.settings.root */
const Root = Schema.String.check(Schema.isPattern(/^(?!\.{0,2}(?:\/|$))/u));

/** @hime5 vpa-skills.settings.skill-name */
const SkillName = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u));

/** @hime5 vpa-skills.settings.skill-names */
const SkillNames = Schema.NonEmptyArray(SkillName);

/** @hime5 vpa-skills.settings.skill-source */
const SkillSource = Schema.Struct({
  commit: Commit,
  root: Schema.optional(Root),
  skills: SkillNames,
});

/** @hime5 vpa-skills.settings.settings */
export const SettingsSchema = Schema.Record(Repository, SkillSource);

export type Settings = typeof SettingsSchema.Type;
