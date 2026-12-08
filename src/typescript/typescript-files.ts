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

/** @internal */
export type CompilerOptionsLike = Readonly<Partial<Record<"module" | "moduleResolution", number>>>;

/** @hime5 vite-plus-adopt.typescript-files.root Directory that relative file names given to the parser are resolved against. */
const ROOT = "/";

/** @hime5 vite-plus-adopt.typescript-files.script-kind-position Position of the script kind among the arguments after the text in the TypeScript createSourceFile signature. */
const SCRIPT_KIND_AFTER_TEXT = 2;

/** @hime5 vite-plus-adopt.typescript-files.resolution-names Maps numeric module resolution kinds to the names the module mode check understands, treating NodeNext as Node16. */
const RESOLUTION_NAMES: ReadonlyMap<number, ModeOptions["moduleResolution"]> = new Map([
  [ModuleResolutionKind.Node10, "Node10"],
  [ModuleResolutionKind.Node16, "Node16"],
  [ModuleResolutionKind.NodeNext, "Node16"],
  [ModuleResolutionKind.Bundler, "Bundler"],
]);

/** @hime5 vite-plus-adopt.typescript-files.module-names Maps numeric module kinds to the names the module mode check understands, treating NodeNext as Node16. */
const MODULE_NAMES: ReadonlyMap<number, ModeOptions["module"]> = new Map([
  [ModuleKind.CommonJS, "CommonJS"],
  [ModuleKind.ESNext, "ESNext"],
  [ModuleKind.Node16, "Node16"],
  [ModuleKind.NodeNext, "Node16"],
]);

/** @hime5 vite-plus-adopt.typescript-files.script-kinds Every valid numeric script kind, used to recognize one among loosely typed arguments. */
const SCRIPT_KINDS: ReadonlySet<unknown> = new Set(Rec.values(ScriptKind));

const resolutionNameOf = (kind: number | undefined): ModeOptions["moduleResolution"] =>
  Option.fromNullishOr(kind).pipe(
    Option.flatMapNullishOr((value) => RESOLUTION_NAMES.get(value)),
    Option.getOrElse((): ModeOptions["moduleResolution"] => "Node10"),
  );

const moduleNameOf = (kind: number | undefined): ModeOptions["module"] =>
  Option.fromNullishOr(kind).pipe(
    Option.flatMapNullishOr((value) => MODULE_NAMES.get(value)),
    Option.getOrElse((): ModeOptions["module"] => "CommonJS"),
  );

const modeOptionsOf = (options: CompilerOptionsLike): ModeOptions => ({
  moduleResolution: resolutionNameOf(options.moduleResolution),
  module: moduleNameOf(options.module),
});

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

const isScriptKind = (value: unknown): value is ScriptKind =>
  Predicate.isNumber(value) && SCRIPT_KINDS.has(value);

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

/** @hime5 vite-plus-adopt.typescript-files.file-functions Source file functions that stand in for the TypeScript compiler API in adopted code. */
export const fileFunctions = { bindSourceFile, createSourceFile, getModeForUsageLocation };
