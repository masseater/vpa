import { Array as Arr, Formatter, Predicate, Record as Rec, pipe } from "effect";

import type { Place } from "./layers.ts";
import type { Misfit } from "./misfit.ts";
import { isPlainObject } from "./plain-object.ts";

const isWhole = (value: unknown): boolean =>
  Predicate.isNull(value) ||
  Predicate.isString(value) ||
  Predicate.isBoolean(value) ||
  Number.isFinite(value);

/** @internal */
export const notJsonIn =
  (at: Place) =>
  (value: unknown): readonly Misfit[] => {
    if (isWhole(value)) {
      return [];
    }
    if (Arr.isArray(value)) {
      return pipe(
        value,
        Arr.flatMap((item, index) => notJsonIn([...at, index])(item)),
      );
    }
    if (isPlainObject(value)) {
      return pipe(
        value,
        Rec.filter(Predicate.isNotUndefined),
        Rec.toEntries,
        Arr.flatMap(([name, item]) => notJsonIn([...at, name])(item)),
      );
    }
    return [{ at, told: `JSON で書ける値にする。今は ${Formatter.format(value)}` }];
  };
