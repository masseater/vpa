/** @hime5 vpa-skills.test.skill-tasks.files */
export type Files = Readonly<Record<string, string>>;

/** @hime5 vpa-skills.test.skill-tasks.install-agent-skills-start */
export const INSTALL_AGENT_SKILLS_START: Files = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  "docs/agent-skills/release-notes/SKILL.md":
    "---\nname: release-notes\ndescription: Use when writing release notes.\n---\n\n# release-notes\n",
  "docs/agent-skills/drafts/notes.md": "# Drafts\n",
  "vite.config.ts": "export default {};\n",
};
