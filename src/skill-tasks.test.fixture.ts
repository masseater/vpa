/** @hime5 vite-plus-adopt.test.skill-tasks.files */
export type Files = Readonly<Record<string, string>>;

/** @hime5 vite-plus-adopt.test.skill-tasks.configure-checks-start */
export const CONFIGURE_CHECKS_START: Files = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "libs/app/package.json": '{ "name": "app", "dependencies": { "effect": "4.1.2" } }\n',
  "libs/legacy/package.json": '{ "name": "legacy", "devDependencies": { "vitest": "4.1.0" } }\n',
  ".textlintrc.json": '{ "rules": {} }\n',
  "commitlint.config.mjs": 'export default { rules: { "type-empty": [2, "never"] } };\n',
  "README.md": "# Fixture\n",
  "vite.config.ts": "export default {};\n",
};

/** @hime5 vite-plus-adopt.test.skill-tasks.app-with-vitest */
export const APP_WITH_VITEST: Files = {
  "libs/app/package.json": '{ "name": "app", "dependencies": { "vitest": "4.1.0" } }\n',
};

/** @hime5 vite-plus-adopt.test.skill-tasks.wire-git-hooks-start */
export const WIRE_GIT_HOOKS_START: Files = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  "vite.config.ts": "export default {};\n",
};

/** @hime5 vite-plus-adopt.test.skill-tasks.install-agent-skills-start */
export const INSTALL_AGENT_SKILLS_START: Files = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  "docs/agent-skills/release-notes/SKILL.md":
    "---\nname: release-notes\ndescription: Use when writing release notes.\n---\n\n# release-notes\n",
  "docs/agent-skills/drafts/notes.md": "# Drafts\n",
  "vite.config.ts": "export default {};\n",
};
