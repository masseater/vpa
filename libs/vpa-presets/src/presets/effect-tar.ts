import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.effect-tar */
export const effectTar = definePreset({
  reason: "tar は effect/encoding だけで読み書きする",
  parts: {
    fallow: {
      bannedDependencies: [
        "modern-tar",
        "nanotar",
        "tar",
        "tar-stream",
        "tar-fs",
        "tar-js",
        "tarts",
        "it-tar",
      ],
    },
  },
});
