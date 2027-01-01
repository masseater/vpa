import { defineTool } from "@r_masseater/vpa";
import { defineLinter } from "@r_masseater/vpa-lintframe";
import { lintTrees } from "@r_masseater/vpa-lintframe/tree";
import type { defineRule } from "@r_masseater/vpa-lintframe/tree";

import manifest from "#package.json" with { type: "json" };

import { OwnSchema } from "./settings.ts";

/** @hime5 vpa-treelint.linter.key */
const KEY = "treelint";

type Frame = ReturnType<
  typeof defineLinter<ReturnType<typeof defineRule>, typeof OwnSchema.fields>
>;

/** @hime5 vpa-treelint.linter.linter */
const LINTER: Frame = defineLinter({
  files: ["**/*"],
  scope: "file",
  settings: OwnSchema,
  lint: lintTrees({ name: KEY }),
});

/** @hime5 vpa-treelint.linter.treelint */
const TREELINT: ReturnType<typeof defineTool<typeof KEY, Frame["settings"]["Type"], unknown>> =
  defineTool({
    key: KEY,
    manifest,
    module: import.meta.url,
    settings: LINTER.settings,
    takes: "pathspecs",
    fixes: true,
    check: LINTER.check,
    rules: LINTER.rules,
  });

declare module "vite" {
  interface UserConfig {
    readonly treelint?: Frame["settings"]["Type"];
  }
}

/** @stability experimental */
export const treelint = (): typeof TREELINT => TREELINT;

/** @stability experimental */
export const definePlugin: Frame["definePlugin"] = LINTER.definePlugin;

export const nativePlugin: Frame["nativePlugin"] = LINTER.nativePlugin;
