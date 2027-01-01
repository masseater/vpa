import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.effect-csv */
export const effectCsv = definePreset({
  reason: "CSV は effect/encoding だけで読み書きする",
  parts: {
    fallow: {
      bannedDependencies: [
        "papaparse",
        "csv-parse",
        "csv-parser",
        "csv-stringify",
        "fast-csv",
        "@fast-csv/*",
        "d3-dsv",
      ],
    },
  },
});
