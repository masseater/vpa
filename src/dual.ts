import { Function as Fn } from "effect";

/** Call signatures of a two-argument operation usable both data-first and pipeable. */
export interface Dual3<Self, First, Second, Result> {
  (first: First, second: Second): (self: Self) => Result;
  (self: Self, first: First, second: Second): Result;
}

/** Call signatures of a one-argument operation usable both data-first and pipeable. */
export interface Dual2<Self, Other, Result> {
  (other: Other): (self: Self) => Result;
  (self: Self, other: Other): Result;
}

/**
 * Argument count at which a three-parameter dual is called data-first.
 * @hime5 vite-plus-adopt.dual.arity-3
 */
const ARITY_3 = 3;

/** Makes a three-parameter function callable both directly and curried for pipe. */
export const dual3 = <Self, First, Second, Result>(
  body: (self: Self, first: First, second: Second) => Result,
): Dual3<Self, First, Second, Result> => Fn.dual(ARITY_3, body);
