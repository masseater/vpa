import { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly attw?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-attw.index.attw */
const ATTW = defineTool({
  key: "attw",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.attw.json"],
  takes: "pathspecs",
  fixes: false,
  check: (context) =>
    Effect.promise(() => import("./check-package/index.ts")).pipe(
      Effect.flatMap(({ attwCheck }) => attwCheck(context)),
    ),
});

/** @stability experimental */
export const attw = (): typeof ATTW => ATTW;
