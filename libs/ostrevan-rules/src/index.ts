import { definePlugin } from "@r_masseater/ostrevan";
import type { DependencyPlugin, Settings } from "@r_masseater/ostrevan";

import { allowed } from "./allowed.ts";
import { banned } from "./banned.ts";
import { exactDependencies } from "./exact-dependencies.ts";
import { peerRanges } from "./peer-ranges.ts";
import { sameSpecifier } from "./same-specifier.ts";

export const dependencies: DependencyPlugin = definePlugin({
  rules: {
    allowed,
    banned,
    "exact-dependencies": exactDependencies,
    "same-specifier": sameSpecifier,
    "peer-ranges": peerRanges,
  },
});

export const recommended = (): Settings => ({
  plugins: { dependencies },
  rules: {
    "dependencies/same-specifier": "error",
    "dependencies/peer-ranges": "error",
  },
});
