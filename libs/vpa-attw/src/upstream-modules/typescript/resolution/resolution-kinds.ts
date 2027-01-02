import { Option } from "effect";
import { ModuleResolutionKind } from "tsrs/sync";

import type { ResolutionKind } from "./resolution-types.ts";

/** @hime5 vpa-attw.resolution-kinds.resolution-kinds-by-name */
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
