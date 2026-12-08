import { Option, Predicate, Record as Rec } from "effect";
import { ScriptKind } from "tsrs/ast";
import type { Node, SourceFile } from "tsrs/ast";
import { ModuleKind, ModuleResolutionKind } from "tsrs/sync";

import { bindSourceFile } from "./binder.ts";
import { getModeForUsageLocation as modeForUsage } from "./module-mode.ts";
import type { ModeOptions } from "./module-mode.ts";
import { getNormalizedAbsolutePath } from "./paths.ts";
import { modeToNumber } from "./resolution-mode-numbers.ts";
import { parseSourceFile } from "./ts-api.ts";

/**
 * Module and module resolution settings as the numeric enums a caller passes.
 * @internal
 */
export type CompilerOptionsLike = Readonly<Partial<Record<"module" | "moduleResolution", number>>>;

/**
 * Directory that relative file names given to the parser are resolved against.
 * @hime5 vite-plus-adopt.typescript-files.root
 */
const ROOT = "/";

/**
 * Position of the script kind among the arguments after the text in the TypeScript createSourceFile
 * signature.
 * @hime5 vite-plus-adopt.typescript-files.script-kind-position
 */
const SCRIPT_KIND_AFTER_TEXT = 2;

/**
 * Maps numeric module resolution kinds to the names the module mode check understands, treating
 * NodeNext as Node16.
 * @hime5 vite-plus-adopt.typescript-files.resolution-names
 */
const RESOLUTION_NAMES: ReadonlyMap<number, ModeOptions["moduleResolution"]> = new Map([
  [ModuleResolutionKind.Node10, "Node10"],
  [ModuleResolutionKind.Node16, "Node16"],
  [ModuleResolutionKind.NodeNext, "Node16"],
  [ModuleResolutionKind.Bundler, "Bundler"],
]);

/**
 * Maps numeric module kinds to the names the module mode check understands, treating NodeNext as
 * Node16.
 * @hime5 vite-plus-adopt.typescript-files.module-names
 */
const MODULE_NAMES: ReadonlyMap<number, ModeOptions["module"]> = new Map([
  [ModuleKind.CommonJS, "CommonJS"],
  [ModuleKind.ESNext, "ESNext"],
  [ModuleKind.Node16, "Node16"],
  [ModuleKind.NodeNext, "Node16"],
]);

/**
 * Every valid numeric script kind, used to recognize one among loosely typed arguments.
 * @hime5 vite-plus-adopt.typescript-files.script-kinds
 */
const SCRIPT_KINDS: ReadonlySet<unknown> = new Set(Rec.values(ScriptKind));

/** Names a numeric module resolution kind, falling back to Node10 when absent or unknown. */
const resolutionNameOf = (kind: number | undefined): ModeOptions["moduleResolution"] =>
  Option.fromNullishOr(kind).pipe(
    Option.flatMapNullishOr((value) => RESOLUTION_NAMES.get(value)),
    Option.getOrElse((): ModeOptions["moduleResolution"] => "Node10"),
  );

/** Names a numeric module kind, falling back to CommonJS when absent or unknown. */
const moduleNameOf = (kind: number | undefined): ModeOptions["module"] =>
  Option.fromNullishOr(kind).pipe(
    Option.flatMapNullishOr((value) => MODULE_NAMES.get(value)),
    Option.getOrElse((): ModeOptions["module"] => "CommonJS"),
  );

/** Converts numeric compiler options into the named settings the module mode check takes. */
const modeOptionsOf = (options: CompilerOptionsLike): ModeOptions => ({
  moduleResolution: resolutionNameOf(options.moduleResolution),
  module: moduleNameOf(options.module),
});

/**
 * Tells whether an import is resolved as ESM or CommonJS, in the TypeScript API shape that adopted
 * code calls.
 */
const getModeForUsageLocation = (
  sourceFile: SourceFile,
  usage: Node,
  options: CompilerOptionsLike,
): ModuleKind | undefined =>
  Option.getOrUndefined(
    modeForUsage(sourceFile, usage, modeOptionsOf(options)).pipe(
      Option.map((mode) => modeToNumber(mode)),
    ),
  );

/** Recognizes a value as one of the parser's script kinds. */
const isScriptKind = (value: unknown): value is ScriptKind =>
  Predicate.isNumber(value) && SCRIPT_KINDS.has(value);

/**
 * Parses a file with the TypeScript createSourceFile signature, honoring a script kind if one is
 * passed.
 */
const createSourceFile = (
  fileName: string,
  text: string,
  ...parseArguments: readonly unknown[]
): SourceFile =>
  parseSourceFile(
    getNormalizedAbsolutePath(fileName, ROOT),
    text,
    Option.liftPredicate(parseArguments[SCRIPT_KIND_AFTER_TEXT], isScriptKind),
  );

/**
 * Source file functions that stand in for the TypeScript compiler API in adopted code.
 * @hime5 vite-plus-adopt.typescript-files.file-functions
 */
export const fileFunctions = { bindSourceFile, createSourceFile, getModeForUsageLocation };
