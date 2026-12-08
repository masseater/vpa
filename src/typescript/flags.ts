import { Array as Arr, Function as Fn } from "effect";

/** @hime5 vite-plus-adopt.flags.data-first-arity Argument count at which the flag helpers take the flags first instead of returning a curried function. */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.flags.empty Bit set with no flag raised, the start of every combination and the result of disjoint masks. */
export const EMPTY = 0;

/** @hime5 vite-plus-adopt.flags.set-bit Remainder that marks the lowest bit as raised when a number is split into binary digits. */
const SET_BIT = 1;

/** @hime5 vite-plus-adopt.flags.binary-base Base used to walk a bit set one binary digit at a time without bitwise operators. */
const BINARY = 2;

const sharedFlags = (left: number, right: number): number => {
  if (left === EMPTY || right === EMPTY) {
    return EMPTY;
  }
  const lowest = Number(left % BINARY === SET_BIT && right % BINARY === SET_BIT);
  return lowest + BINARY * sharedFlags(Math.floor(left / BINARY), Math.floor(right / BINARY));
};

export const hasFlag: {
  (mask: number): (flags: number) => boolean;
  (flags: number, mask: number): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (flags: number, mask: number): boolean => sharedFlags(flags, mask) !== EMPTY,
);

export const withFlags: {
  (mask: number): (flags: number) => number;
  (flags: number, mask: number): number;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (flags: number, mask: number): number => flags + mask - sharedFlags(flags, mask),
);

export const withoutFlags: {
  (mask: number): (flags: number) => number;
  (flags: number, mask: number): number;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (flags: number, mask: number): number => flags - sharedFlags(flags, mask),
);

export const combineFlags = (...masks: readonly number[]): number =>
  Arr.reduce(masks, EMPTY, withFlags);
