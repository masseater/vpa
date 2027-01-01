import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.named-exports */
export const namedExports = definePreset({
  reason: "使う側と作る側で名前がそろうよう、名前付き export だけを使う",
  parts: {
    lint: {
      plugins: ["import"],
      rules: {
        "import/no-default-export": "error",
        "import/no-named-export": "off",
        "import/prefer-default-export": "off",
        "import/group-exports": "off",
        "import/exports-last": "off",
      },
      overrides: [{ files: ["**/*.config.ts"], rules: { "import/no-default-export": "off" } }],
    },
  },
});
