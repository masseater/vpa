import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.vp-run */
export const vpRun = definePreset({
  reason: "タスクは vp run に書く",
  parts: {
    bannedFiles: { files: ["**/turbo.{json,jsonc}", "**/nx.json"] },
    fallow: { bannedDependencies: ["turbo", "nx"] },
  },
});
