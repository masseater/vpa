import { Array as Arr } from "effect";

import { dual2 } from "#/upstream-modules/typescript/dual.ts";
/** @hime5 vpa-attw.flags.no-flags */
export const NO_FLAGS = 0;

/** @hime5 vpa-attw.flags.set-bit */
const SET_BIT = 1;

/** @hime5 vpa-attw.flags.bit-base */
const BIT_BASE = 2;

const sharedFlags = (left: number, right: number): number => {
  if (left === NO_FLAGS || right === NO_FLAGS) {
    return NO_FLAGS;
  }
  const lowest = Number(left % BIT_BASE === SET_BIT && right % BIT_BASE === SET_BIT);
  return lowest + BIT_BASE * sharedFlags(Math.floor(left / BIT_BASE), Math.floor(right / BIT_BASE));
};

export const hasFlag = dual2(
  (flags: number, mask: number): boolean => sharedFlags(flags, mask) !== NO_FLAGS,
);

export const withFlags = dual2(
  (flags: number, mask: number): number => flags + mask - sharedFlags(flags, mask),
);

export const withoutFlags = dual2(
  (flags: number, mask: number): number => flags - sharedFlags(flags, mask),
);

export const combineFlags = (...masks: readonly number[]): number =>
  Arr.reduce(masks, NO_FLAGS, withFlags);
