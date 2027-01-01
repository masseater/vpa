import { LIBRARIES } from "./libraries.ts";
import { namedExports } from "./named-exports.ts";
import { nothingUnused } from "./nothing-unused.ts";
import { simpleCode } from "./simple-code.ts";
import { TOOLS } from "./tools.ts";

/** @hime5 vpa-presets.presets.built-in */
export const BUILT_IN = {
  ...LIBRARIES,
  ...TOOLS,
  "named-exports": namedExports,
  "nothing-unused": nothingUnused,
  "simple-code": simpleCode,
};
