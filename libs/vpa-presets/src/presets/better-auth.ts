import { definePreset } from "#/define-preset.ts";

/** @hime5 vpa-presets.presets.better-auth */
export const betterAuth = definePreset({
  reason: "認証は better-auth で行う",
  parts: {
    fallow: {
      bannedDependencies: [
        "next-auth",
        "@auth/*",
        "lucia",
        "passport",
        "passport-github2",
        "passport-google-oauth20",
        "passport-jwt",
        "passport-local",
        "@clerk/*",
        "firebase/auth",
        "@supabase/*",
      ],
    },
  },
});
