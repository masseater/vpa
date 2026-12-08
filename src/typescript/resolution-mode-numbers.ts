import { Option } from "effect";
import { ModuleKind } from "tsrs/sync";

import type { ResolutionMode } from "./resolution-types.ts";

/**
 * Module kind number the compiler uses for each resolution mode.
 * @hime5 vite-plus-adopt.resolution-mode-numbers.mode-numbers
 */
const MODE_NUMBERS: Readonly<Record<ResolutionMode, ModuleKind>> = {
  CommonJS: ModuleKind.CommonJS,
  ESNext: ModuleKind.ESNext,
};

/**
 * Resolution mode for each module kind number the compiler reports.
 * @hime5 vite-plus-adopt.resolution-mode-numbers.modes-by-number
 */
const MODES_BY_NUMBER: ReadonlyMap<number, ResolutionMode> = new Map([
  [ModuleKind.CommonJS, "CommonJS"],
  [ModuleKind.ESNext, "ESNext"],
]);

/** Reads the resolution mode from a module kind number, if it names one. */
export const modeFromNumber = (mode: number | undefined): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(mode).pipe(
    Option.flatMap((value) => Option.fromNullishOr(MODES_BY_NUMBER.get(value))),
  );

/** Gives the module kind number the compiler expects for a resolution mode. */
export const modeToNumber = (mode: ResolutionMode): ModuleKind => MODE_NUMBERS[mode];
