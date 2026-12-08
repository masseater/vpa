import { Option, Array as Arr, Record as Rec, pipe, Function as Fn } from "effect";

import type { CommandEffect } from "#/command.ts";

import { HOOKS, usage } from "./hooks.ts";
import { runAllChecks } from "./run-checks.ts";

/**
 * Argument count at which the dual entry point is called with the repository root first.
 * @hime5 vite-plus-adopt.vpa.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Runs every configured check without arguments, or the hook a flag names, or prints usage for an
 * unknown flag.
 * @internal
 */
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
