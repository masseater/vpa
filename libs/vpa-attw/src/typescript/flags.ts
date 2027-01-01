import { Array as Arr } from "effect";

import { dual2 } from "#/typescript/dual.ts";
/** @hime5 vpa-attw.flags.empty */
export const EMPTY = 0;

/** @hime5 vpa-attw.flags.set-bit */
const SET_BIT = 1;

/** @hime5 vpa-attw.flags.binary-base */
const BINARY = 2;

const sharedFlags = (left: number, right: number): number => {
  if (left === EMPTY || right === EMPTY) {
    return EMPTY;
  }
  const lowest = Number(left % BINARY === SET_BIT && right % BINARY === SET_BIT);
  return lowest + BINARY * sharedFlags(Math.floor(left / BINARY), Math.floor(right / BINARY));
};

export const hasFlag = dual2(
  (flags: number, mask: number): boolean => sharedFlags(flags, mask) !== EMPTY,
);

export const withFlags = dual2(
  (flags: number, mask: number): number => flags + mask - sharedFlags(flags, mask),
);

export const withoutFlags = dual2(
  (flags: number, mask: number): number => flags - sharedFlags(flags, mask),
);

export const combineFlags = (...masks: readonly number[]): number =>
  Arr.reduce(masks, EMPTY, withFlags);
