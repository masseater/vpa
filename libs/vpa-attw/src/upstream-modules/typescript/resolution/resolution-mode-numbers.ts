import { Option } from "effect";
import { ModuleKind } from "tsrs/sync";

import { EMIT_MODULE_KIND } from "./resolution-types.ts";
import type { ResolutionMode } from "./resolution-types.ts";

/** @hime5 vpa-attw.resolution-mode-numbers.modes-by-number */
const MODES_BY_NUMBER: ReadonlyMap<number, ResolutionMode> = new Map([
  [ModuleKind.CommonJS, EMIT_MODULE_KIND.CommonJS],
  [ModuleKind.ESNext, EMIT_MODULE_KIND.ESNext],
]);

export const modeFromNumber = (mode: number | undefined): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(mode).pipe(
    Option.flatMap((value) => Option.fromNullishOr(MODES_BY_NUMBER.get(value))),
  );
