import { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly fallow?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-fallow.index.fallow */
const FALLOW = defineTool({
  key: "fallow",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.fallowrc.json*", "**/fallow.toml", "**/.fallow.toml"],
  takes: "pathspecs",
  fixes: false,
  check: (context) =>
    Effect.promise(() => import("./fallow-check.ts")).pipe(
      Effect.flatMap(({ fallowCheck }) => fallowCheck(context)),
    ),
});

/** @stability experimental */
export const fallow = (): typeof FALLOW => FALLOW;
