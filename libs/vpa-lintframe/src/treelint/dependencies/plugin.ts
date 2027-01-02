import { definePlugin } from "#/treelint/linter.ts";

import { banned } from "./banned.ts";
import { peerRanges } from "./peer-ranges.ts";
import { versions } from "./versions.ts";

/** @hime5 vpa-lintframe.treelint.dependencies.plugin */
const DEPENDENCIES: ReturnType<typeof definePlugin> = definePlugin({
  rules: {
    banned,
    "peer-ranges": peerRanges,
    versions,
  },
});

/** @stability experimental */
export const dependencies = (): typeof DEPENDENCIES => DEPENDENCIES;
