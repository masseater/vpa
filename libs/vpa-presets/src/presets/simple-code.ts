import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.simple-code */
export const simpleCode = definePreset({
  reason: "重複、循環、込み入った関数を残さない",
  parts: {
    fallow: {
      health: { maxCyclomatic: 20, maxCognitive: 15, maxCrap: 30, maxUnitSize: 60 },
      duplication: { enabled: true, threshold: 1, ignore: ["**/vite.config.ts"] },
      rules: {
        "circular-dependency": "error",
        "re-export-cycle": "error",
        "high-cyclomatic-complexity": "error",
        "high-cognitive-complexity": "error",
        "high-crap-score": "error",
        "thin-wrapper": "error",
        "prop-drilling": "error",
        "duplicate-prop-shape": "error",
        "css-duplicate-block": "error",
        "css-selector-complexity": "error",
        "css-token-drift": "error",
      },
      bannedDependencies: ["jscpd"],
    },
    bannedFiles: { files: ["**/.jscpd.json"] },
  },
});
