import { Predicate } from "effect";

/** @internal */
export const isPlainObject: Predicate.Refinement<
  unknown,
  Readonly<Record<string, unknown>>
> = Predicate.compose(
  Predicate.isObject,
  (value): value is Readonly<Record<string, unknown>> =>
    Object.getPrototypeOf(value) === Object.prototype,
);
