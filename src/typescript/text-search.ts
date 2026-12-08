import { Option, String as Str } from "effect";

import { dual3 } from "#/dual.ts";

/** @hime5 vite-plus-adopt.text-search.start Offset of the first character of a text. */
const START = 0;

export const indexFrom = dual3(
  (text: string, search: string, from: number): Option.Option<number> =>
    Option.map(Str.indexOf(search)(Str.slice(from)(text)), (found) => found + from),
);

export const lastIndexUpTo = dual3(
  (text: string, search: string, position: number): Option.Option<number> =>
    Str.lastIndexOf(search)(Str.slice(START, Math.max(position, START) + search.length)(text)),
);
