import { Option, Array as Arr, Record as Rec, pipe, Function as Fn } from "effect";

import type { CommandEffect } from "#/command.ts";

import { HOOKS, usage } from "./hooks.ts";
import { runAllChecks } from "./run-checks.ts";

/** @hime5 vite-plus-adopt.vpa.data-first-arity Argument count at which the dual entry point is called with the repository root first. */
const DATA_FIRST_ARITY = 2;

/** @internal */
export const runVpa: {
  (args: readonly string[]): (root: string) => CommandEffect;
  (root: string, args: readonly string[]): CommandEffect;
} = Fn.dual(DATA_FIRST_ARITY, (root: string, args: readonly string[]): CommandEffect =>
  pipe(
    args,
    Arr.match({
      onEmpty: () => runAllChecks(root),
      onNonEmpty: ([flag, ...rest]) =>
        pipe(
          Rec.get(HOOKS, flag),
          Option.match({ onNone: () => usage, onSome: (hook) => hook(root, rest) }),
        ),
    }),
  ),
);
