import { Option } from "effect";
import { ModuleKind } from "tsrs/sync";

import type { ResolutionMode } from "./resolution-types.ts";

/** @hime5 vite-plus-adopt.resolution-mode-numbers.mode-numbers Module kind number the compiler uses for each resolution mode. */
const MODE_NUMBERS: Readonly<Record<ResolutionMode, ModuleKind>> = {
  CommonJS: ModuleKind.CommonJS,
  ESNext: ModuleKind.ESNext,
};

/** @hime5 vite-plus-adopt.resolution-mode-numbers.modes-by-number Resolution mode for each module kind number the compiler reports. */
const MODES_BY_NUMBER: ReadonlyMap<number, ResolutionMode> = new Map([
  [ModuleKind.CommonJS, "CommonJS"],
  [ModuleKind.ESNext, "ESNext"],
]);

export const modeFromNumber = (mode: number | undefined): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(mode).pipe(
    Option.flatMap((value) => Option.fromNullishOr(MODES_BY_NUMBER.get(value))),
  );

export const modeToNumber = (mode: ResolutionMode): ModuleKind => MODE_NUMBERS[mode];
