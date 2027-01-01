import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.vpa-skills */
export const vpaSkills = definePreset({
  reason: "スキルは skills だけに書く",
  parts: {
    bannedFiles: { files: ["**/skills-lock.json", "**/.claude/rules/**"] },
    fallow: { bannedDependencies: ["skills"] },
  },
});
