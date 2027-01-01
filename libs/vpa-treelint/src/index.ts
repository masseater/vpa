import type { treelint as tool } from "./linter.ts";

type TreelintSettings = ReturnType<typeof tool>["settings"]["Type"];

declare module "vite" {
  interface UserConfig {
    readonly treelint?: TreelintSettings;
  }
}

export { definePlugin, defineRule, nativePlugin, treelint } from "./linter.ts";
