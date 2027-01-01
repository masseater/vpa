import { betterAuth } from "./better-auth.ts";
import { effectCsv } from "./effect-csv.ts";
import { effectTar } from "./effect-tar.ts";
import { openfeature } from "./openfeature.ts";
import { stripe } from "./stripe.ts";

/** @hime5 vpa-presets.presets.libraries */
export const LIBRARIES = {
  "better-auth": betterAuth,
  "effect-csv": effectCsv,
  "effect-tar": effectTar,
  openfeature,
  stripe,
};
