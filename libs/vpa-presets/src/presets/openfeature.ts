import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.openfeature */
export const openfeature = definePreset({
  reason: "機能フラグは OpenFeature で読む",
  parts: {
    fallow: {
      flags: {
        sdkPatterns: [
          { function: "getBooleanValue", nameArg: 0, provider: "OpenFeature" },
          { function: "getStringValue", nameArg: 0, provider: "OpenFeature" },
          { function: "getNumberValue", nameArg: 0, provider: "OpenFeature" },
          { function: "getObjectValue", nameArg: 0, provider: "OpenFeature" },
          { function: "getBooleanDetails", nameArg: 0, provider: "OpenFeature" },
          { function: "getStringDetails", nameArg: 0, provider: "OpenFeature" },
          { function: "getNumberDetails", nameArg: 0, provider: "OpenFeature" },
          { function: "getObjectDetails", nameArg: 0, provider: "OpenFeature" },
          { function: "getBoolean", nameArg: 0, provider: "OpenFeature (Effect service)" },
        ],
      },
      rules: { "feature-flag": "error" },
      bannedDependencies: [
        "launchdarkly-js-client-sdk",
        "launchdarkly-node-client-sdk",
        "launchdarkly-node-server-sdk",
        "launchdarkly-react-client-sdk",
        "@launchdarkly/*",
        "@growthbook/*",
        "unleash-client",
        "flagsmith",
        "@vercel/flags",
      ],
    },
  },
});
