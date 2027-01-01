import { vitest } from "./vitest.ts";
import { vpFmt } from "./vp-fmt.ts";
import { vpLint } from "./vp-lint.ts";
import { vpRun } from "./vp-run.ts";
import { vpaGitHooks } from "./vpa-git-hooks.ts";
import { vpaSkills } from "./vpa-skills.ts";

/** @hime5 vpa-presets.presets.tools */
export const TOOLS = {
  vitest,
  "vp-fmt": vpFmt,
  "vp-lint": vpLint,
  "vp-run": vpRun,
  "vpa-git-hooks": vpaGitHooks,
  "vpa-skills": vpaSkills,
};
