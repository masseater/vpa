/** @hime5 vpa-git-hooks.test.skill-tasks.files */
export type Files = Readonly<Record<string, string>>;

/** @hime5 vpa-git-hooks.test.skill-tasks.wire-git-hooks-start */
export const WIRE_GIT_HOOKS_START: Files = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  "vite.config.ts": "export default {};\n",
};
