import { Array as Arr, Function as Fn } from "effect";

/**
 * Argument count at which the flag helpers take the flags first instead of returning a curried
 * function.
 * @hime5 vite-plus-adopt.flags.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Bit set with no flag raised, the start of every combination and the result of disjoint masks.
 * @hime5 vite-plus-adopt.flags.empty
 */
export const EMPTY = 0;

/**
 * Remainder that marks the lowest bit as raised when a number is split into binary digits.
 * @hime5 vite-plus-adopt.flags.set-bit
 */
const SET_BIT = 1;

/**
 * Base used to walk a bit set one binary digit at a time without bitwise operators.
 * @hime5 vite-plus-adopt.flags.binary-base
 */
const BINARY = 2;

/** Bitwise AND of two bit sets computed arithmetically, since bitwise operators are not allowed. */
const sharedFlags = (left: number, right: number): number => {
  if (left === EMPTY || right === EMPTY) {
    return EMPTY;
  }
  const lowest = Number(left % BINARY === SET_BIT && right % BINARY === SET_BIT);
  return lowest + BINARY * sharedFlags(Math.floor(left / BINARY), Math.floor(right / BINARY));
};

/** Tells whether a bit set has any of the bits of a mask raised. */
export const hasFlag: {
  (mask: number): (flags: number) => boolean;
  (flags: number, mask: number): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (flags: number, mask: number): boolean => sharedFlags(flags, mask) !== EMPTY,
);

/** Raises the bits of a mask in a bit set, as a bitwise OR. */
export const withFlags: {
  (mask: number): (flags: number) => number;
  (flags: number, mask: number): number;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (flags: number, mask: number): number => flags + mask - sharedFlags(flags, mask),
);

/** Clears the bits of a mask from a bit set. */
export const withoutFlags: {
  (mask: number): (flags: number) => number;
  (flags: number, mask: number): number;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (flags: number, mask: number): number => flags - sharedFlags(flags, mask),
);

/** Merges several masks into one bit set. */
export const combineFlags = (...masks: readonly number[]): number =>
  Arr.reduce(masks, EMPTY, withFlags);
