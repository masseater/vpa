import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.vitest */
export const vitest = definePreset({
  reason: "単体のテストは Vitest、画面のテストは Playwright で書く",
  parts: {
    test: { passWithNoTests: true },
    lint: {
      plugins: ["eslint", "vitest"],
      rules: {
        "vitest/consistent-test-it": "off",
        "vitest/expect-expect": [
          "error",
          { assertFunctionNames: ["expect", "expect*", "assert*", "waitFor*", "run", "*.run"] },
        ],
        "vitest/max-expects": "off",
        "vitest/no-conditional-in-test": "off",
        "vitest/no-hooks": "off",
        "vitest/no-importing-vitest-globals": "off",
        "vitest/no-standalone-expect": "off",
        "vitest/padding-around-after-all-blocks": "off",
        "vitest/padding-around-test-blocks": "off",
        "vitest/prefer-called-times": "off",
        "vitest/prefer-describe-function-title": "off",
        "vitest/prefer-expect-assertions": "off",
        "vitest/prefer-import-in-mock": "off",
        "vitest/prefer-lowercase-title": "off",
        "vitest/prefer-to-be-falsy": "off",
        "vitest/prefer-to-be-truthy": "off",
        "vitest/require-hook": "off",
        "vitest/require-test-timeout": "off",
        "vitest/require-top-level-describe": "off",
        "vitest/valid-expect": ["error", { maxArgs: 2 }],
        "vitest/valid-title": ["error", { allowArguments: true }],
      },
      overrides: [
        {
          files: ["**/*.test.{ts,tsx}", "**/*.test.fixture.ts"],
          rules: {
            "eslint/max-lines": ["error", { max: 1500, skipBlankLines: true, skipComments: true }],
          },
        },
      ],
    },
    bannedFiles: { files: ["**/jest.config.*"] },
    fallow: {
      bannedDependencies: [
        "jest",
        "jest-circus",
        "jest-cli",
        "jest-environment-jsdom",
        "jest-environment-node",
        "jest-mock",
        "babel-jest",
        "@jest/*",
        "ts-jest",
        "mocha",
        "jasmine",
        "jasmine-core",
        "ava",
        "cypress",
        "tap",
        "uvu",
      ],
    },
  },
});
