import type { installAll } from "@r_masseater/vpa";
import { callAddon, exposes, loadAddon } from "@r_masseater/vpa-lintframe/addon";
import type { Effect } from "effect";

/** @internal */
export type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-treelint.addon.problem */
export interface Problem {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

/** @hime5 vpa-treelint.addon.read-output */
export interface ReadOutput {
  readonly path: string;
  readonly language: string;
  readonly text?: string;
  readonly tree?: Uint8Array;
  readonly problem?: Problem;
}

/** @hime5 vpa-treelint.addon.fix */
export interface Fix {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** @hime5 vpa-treelint.addon.written-fixes */
export interface WrittenFixes {
  readonly written: string;
  readonly fixes: readonly Fix[];
}

/** @hime5 vpa-treelint.addon.native */
export interface Native {
  readonly readTrees: (root: string, paths: readonly string[]) => readonly ReadOutput[];
  readonly placeFixes: (given: WrittenFixes) => readonly Fix[];
  readonly startSpans: () => void;
  readonly takeSpans: () => string;
}

const isNative = exposes<Native>(["readTrees", "placeFixes", "startSpans", "takeSpans"]);

/**
 * @hime5 vpa-treelint.addon.addon
 * @internal
 */
export const addon: Effect.Effect<Native, ToolError> = loadAddon({
  packageName: "@r_masseater/vpa-treelint",
  binary: "vpa-treelint",
  from: import.meta.url,
  isAddon: isNative,
});

/** @internal */
export const callTreelint = <Value>(
  files: number,
  call: (native: Native) => Value,
): Effect.Effect<Value, ToolError> => callAddon({ addon, name: "treelint", files, call });
