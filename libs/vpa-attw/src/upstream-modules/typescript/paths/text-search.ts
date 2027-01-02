import { Option, String as Str } from "effect";

import { dual3 } from "#/upstream-modules/typescript/dual.ts";

export const indexFrom = dual3(
  (text: string, search: string, from: number): Option.Option<number> =>
    Option.map(Str.indexOf(search)(Str.slice(from)(text)), (found) => found + from),
);
