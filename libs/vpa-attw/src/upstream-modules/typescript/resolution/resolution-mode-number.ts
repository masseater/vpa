import { ModuleKind } from "tsrs/sync";

import type { ResolutionMode } from "./resolution-types.ts";

/** @hime5 vpa-attw.resolution-mode-number.mode-numbers */
const MODE_NUMBERS: Readonly<Record<ResolutionMode, ModuleKind>> = {
  CommonJS: ModuleKind.CommonJS,
  ESNext: ModuleKind.ESNext,
};

export const modeToNumber = (mode: ResolutionMode): ModuleKind => MODE_NUMBERS[mode];
