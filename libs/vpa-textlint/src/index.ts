import { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

import { SettingsSchema } from "./settings.ts";

declare module "vite" {
  interface UserConfig {
    readonly textlint?: typeof SettingsSchema.Encoded;
  }
}

/** @hime5 vpa-textlint.index.textlint */
const TEXTLINT = defineTool({
  key: "textlint",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  ownConfigFiles: ["**/.textlintrc*", "**/.textlintignore"],
  ownManifestKeys: ["textlint"],
  takes: "pathspecs",
  fixes: true,
  check: (context) =>
    Effect.promise(() => import("./text-checks.ts")).pipe(
      Effect.flatMap(({ textlintCheck }) => textlintCheck(context)),
    ),
});

/** @stability experimental */
export const textlint = (): typeof TEXTLINT => TEXTLINT;
