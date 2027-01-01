import { Option, Schema, pipe } from "effect";

import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.staged-memory */
const StagedMemory = Schema.TemplateLiteral([Schema.Finite, Schema.Literals(["GiB", "MiB"])]).check(
  Schema.isPattern(/^[1-9]\d*[GM]iB$/u),
);

/** @hime5 vpa-presets.presets.staged-command */
const STAGED_COMMAND = "vp staged";

/** @hime5 vpa-presets.presets.vp-fmt */
export const vpFmt = definePreset({
  reason: "整形は vp fmt だけで行い、決め方は vite.config.ts だけに書く",
  parameters: Schema.Struct({ stagedMemory: Schema.optional(StagedMemory) }),
  parts: ({ stagedMemory }) => ({
    fmt: { sortImports: true, sortPackageJson: true, sortTailwindcss: true },
    staged: { "*": "vp fmt --no-error-on-unmatched-pattern" },
    gitHooks: {
      "pre-commit": [
        pipe(
          Option.fromUndefinedOr(stagedMemory),
          Option.match({
            onNone: () => STAGED_COMMAND,
            onSome: (limit) => `GOMEMLIMIT=${limit} ${STAGED_COMMAND}`,
          }),
        ),
      ],
    },
    bannedFiles: {
      files: [
        "**/.editorconfig",
        "**/.oxfmtrc*",
        "**/.prettierignore",
        "**/.prettierrc*",
        "**/prettier.config.*",
      ],
    },
    fallow: {
      bannedDependencies: [
        "prettier",
        "prettier-plugin-organize-imports",
        "prettier-plugin-packagejson",
        "prettier-plugin-tailwindcss",
        "@prettier/*",
        "@biomejs/*",
        "dprint",
      ],
    },
  }),
});
