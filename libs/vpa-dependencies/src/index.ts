import { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly dependencies?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-dependencies.index.dependencies */
const DEPENDENCIES = defineTool({
  key: "dependencies",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  install: (context) =>
    Effect.promise(() => import("./install.ts")).pipe(
      Effect.flatMap(({ install }) => install(context)),
    ),
});

/** @stability experimental */
export const dependencies = (): typeof DEPENDENCIES => DEPENDENCIES;

export { unlinkedTools } from "./install-tools/linked-check.ts";
