import { String as Str } from "effect";
import type { Option } from "effect";

import { dual3 } from "#/upstream-modules/typescript/dual.ts";

/** @hime5 vpa-attw.last-index.start */
const START = 0;

export const lastIndexUpTo = dual3(
  (text: string, search: string, position: number): Option.Option<number> =>
    Str.lastIndexOf(search)(Str.slice(START, Math.max(position, START) + search.length)(text)),
);
