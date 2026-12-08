import { Option, String as Str } from "effect";

import { dual3 } from "#/dual.ts";

/**
 * Offset of the first character of a text.
 * @hime5 vite-plus-adopt.text-search.start
 */
const START = 0;

/**
 * Finds where a search string next occurs at or after a position, as an offset into the whole text.
 */
export const indexFrom = dual3(
  (text: string, search: string, from: number): Option.Option<number> =>
    Option.map(Str.indexOf(search)(Str.slice(from)(text)), (found) => found + from),
);

/** Finds the last occurrence of a search string that starts no later than a position. */
export const lastIndexUpTo = dual3(
  (text: string, search: string, position: number): Option.Option<number> =>
    Str.lastIndexOf(search)(Str.slice(START, Math.max(position, START) + search.length)(text)),
);
