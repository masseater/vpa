import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.vpa-git-hooks */
export const vpaGitHooks = definePreset({
  reason: "フックは gitHooks だけに書く",
  parts: {
    gitHooks: {
      "post-checkout": ['[ "$3" = 0 ] || vp install'],
      "post-merge": ["vp install"],
      "post-rewrite": ["vp install"],
    },
    bannedFiles: {
      files: [
        "**/.husky/**",
        "**/.lefthook/**",
        "**/{lefthook,.lefthook}.{json,jsonc,toml,yaml,yml}",
        "**/{lefthook,.lefthook}-local.{json,jsonc,toml,yaml,yml}",
      ],
    },
    fallow: { bannedDependencies: ["husky", "lefthook"] },
  },
});
