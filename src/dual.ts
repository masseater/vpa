import { Function as Fn } from "effect";

export interface Dual3<Self, First, Second, Result> {
  (first: First, second: Second): (self: Self) => Result;
  (self: Self, first: First, second: Second): Result;
}

export interface Dual2<Self, Other, Result> {
  (other: Other): (self: Self) => Result;
  (self: Self, other: Other): Result;
}

/** @hime5 vite-plus-adopt.dual.arity-3 Argument count at which a three-parameter dual is called data-first. */
const ARITY_3 = 3;

export const dual3 = <Self, First, Second, Result>(
  body: (self: Self, first: First, second: Second) => Result,
): Dual3<Self, First, Second, Result> => Fn.dual(ARITY_3, body);
