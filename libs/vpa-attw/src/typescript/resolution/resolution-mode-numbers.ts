import { Option } from "effect";
import { ModuleKind, ModuleResolutionKind } from "tsrs/sync";

import { EMIT_MODULE_KIND } from "./resolution-types.ts";
import type { ResolutionKind, ResolutionMode } from "./resolution-types.ts";

/** @hime5 vpa-attw.resolution-mode-numbers.mode-numbers */
const MODE_NUMBERS: Readonly<Record<ResolutionMode, ModuleKind>> = {
  CommonJS: ModuleKind.CommonJS,
  ESNext: ModuleKind.ESNext,
};

/** @hime5 vpa-attw.resolution-mode-numbers.modes-by-number */
const MODES_BY_NUMBER: ReadonlyMap<number, ResolutionMode> = new Map([
  [ModuleKind.CommonJS, EMIT_MODULE_KIND.CommonJS],
  [ModuleKind.ESNext, EMIT_MODULE_KIND.ESNext],
]);

export const modeFromNumber = (mode: number | undefined): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(mode).pipe(
    Option.flatMap((value) => Option.fromNullishOr(MODES_BY_NUMBER.get(value))),
  );

export const modeToNumber = (mode: ResolutionMode): ModuleKind => MODE_NUMBERS[mode];

/** @hime5 vpa-attw.resolution-mode-numbers.resolution-kinds-by-name */
const RESOLUTION_KINDS_BY_NAME: ReadonlyMap<string, ResolutionKind> = new Map([
  ["Node10", "Node10"],
  ["Node16", "Node16"],
  ["NodeNext", "Node16"],
  ["Bundler", "Bundler"],
]);

export const resolutionKindOf = (moduleResolution: number): Option.Option<ResolutionKind> =>
  Option.fromNullishOr(ModuleResolutionKind[moduleResolution]).pipe(
    Option.flatMapNullishOr((name) => RESOLUTION_KINDS_BY_NAME.get(name)),
  );
