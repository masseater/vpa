import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.stripe */
export const stripe = definePreset({
  reason: "決済は Stripe で行う",
  parts: {
    fallow: {
      bannedDependencies: [
        "@paypal/*",
        "paypal-rest-sdk",
        "braintree",
        "@paddle/*",
        "@lemonsqueezy/*",
        "square",
      ],
    },
  },
});
