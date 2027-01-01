import { definePlugin } from "#/linter.ts";

import { banned } from "./banned.ts";
import { exact } from "./exact.ts";
import { peerRanges } from "./peer-ranges.ts";
import { sameSpecifier } from "./same-specifier.ts";

/** @hime5 vpa-treelint.dependencies.plugin */
const DEPENDENCIES: ReturnType<typeof definePlugin> = definePlugin({
  rules: {
    banned,
    exact,
    "peer-ranges": peerRanges,
    "same-specifier": sameSpecifier,
  },
});

/** @stability experimental */
export const dependencies = (): typeof DEPENDENCIES => DEPENDENCIES;
