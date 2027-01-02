import { SCRIPT_EXTENSION } from "@r_masseater/glossary";

import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.vp-lint */
export const vpLint = definePreset({
  reason: "lint は vp lint だけで行い、全部の規則を on から始める",
  parts: {
    lint: {
      plugins: [
        "eslint",
        "import",
        "jsdoc",
        "jsx-a11y",
        "node",
        "oxc",
        "promise",
        "react",
        "react-perf",
        "typescript",
        "unicorn",
      ],
      categories: {
        correctness: "error",
        suspicious: "error",
        pedantic: "error",
        perf: "error",
        style: "error",
        restriction: "error",
        nursery: "error",
      },
      options: { denyWarnings: true, reportUnusedDisableDirectives: "error" },
      rules: {
        "eslint/capitalized-comments": "off",
        "eslint/id-length": ["error", { exceptions: ["x", "y"] }],
        "eslint/new-cap": ["error", { capIsNew: false }],
        "eslint/no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
        "eslint/no-magic-numbers": ["error", { ignoreTypeIndexes: true }],
        "eslint/no-undef": "off",
        "eslint/one-var": ["error", "never"],
        "eslint/sort-imports": "off",
        "eslint/sort-keys": "off",
        "import/no-namespace": "off",
        "import/no-nodejs-modules": "off",
        "import/no-unassigned-import": [
          "error",
          { allow: ["**/*.css", "reflect-metadata", "@r_masseater/vpa-*"] },
        ],
        "node/no-top-level-await": "off",
        "oxc/no-rest-spread-properties": "off",
        "react/forbid-component-props": "off",
        "react/function-component-definition": [
          "error",
          { namedComponents: "arrow-function", unnamedComponents: "arrow-function" },
        ],
        "react/jsx-filename-extension": ["error", { extensions: [SCRIPT_EXTENSION.tsx] }],
        "react/react-in-jsx-scope": "off",
        "typescript/no-empty-interface": ["error", { allowSingleExtends: true }],
        "typescript/no-empty-object-type": ["error", { allowInterfaces: "with-single-extends" }],
        "typescript/prefer-readonly-parameter-types": "off",
        "typescript/promise-function-async": "off",
        "unicorn/relative-url-style": ["error", "always"],
      },
      overrides: [
        {
          files: ["**/vite.config.ts"],
          rules: { "eslint/max-lines": "off", "eslint/max-lines-per-function": "off" },
        },
      ],
    },
    bannedFiles: {
      files: [
        "**/.eslintignore",
        "**/.eslintrc*",
        "**/eslint.config.*",
        "**/.oxlintignore",
        "**/.oxlintrc*",
        "**/oxlint.config.*",
      ],
    },
    fallow: {
      bannedDependencies: [
        "eslint",
        "@eslint/*",
        "eslint-config-airbnb",
        "eslint-config-next",
        "eslint-config-prettier",
        "tslint",
        "standard",
        "xo",
      ],
    },
  },
});
