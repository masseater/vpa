import { Option, Predicate, Record as Rec } from "effect";
import { ScriptKind } from "tsrs/ast";
import type { Node, SourceFile } from "tsrs/ast";
import { ModuleKind, ModuleResolutionKind } from "tsrs/sync";

import { bindSourceFile } from "./binder.ts";
import { getModeForUsageLocation as modeForUsage } from "./module-mode.ts";
import type { ModeOptions } from "./module-mode.ts";
import { getNormalizedAbsolutePath } from "./paths.ts";
import { modeToNumber } from "./resolution-mode-numbers.ts";
import { EMIT_MODULE_KIND } from "./resolution-types.ts";
import { parseSourceFile } from "./ts-api.ts";

/**
 * @hime5 vite-plus-adopt.typescript-files.compiler-options-like
 * @internal
 */
export type CompilerOptionsLike = Readonly<Partial<Record<"module" | "moduleResolution", number>>>;

/** @hime5 vite-plus-adopt.typescript-files.root */
const ROOT = "/";

/** @hime5 vite-plus-adopt.typescript-files.script-kind-position */
const SCRIPT_KIND_AFTER_TEXT = 2;

/** @hime5 vite-plus-adopt.typescript-files.resolution-names */
const RESOLUTION_NAMES: ReadonlyMap<number, ModeOptions["moduleResolution"]> = new Map([
  [ModuleResolutionKind.Node10, "Node10"],
  [ModuleResolutionKind.Node16, "Node16"],
  [ModuleResolutionKind.NodeNext, "Node16"],
  [ModuleResolutionKind.Bundler, "Bundler"],
]);

/** @hime5 vite-plus-adopt.typescript-files.module-names */
const MODULE_NAMES: ReadonlyMap<number, ModeOptions["module"]> = new Map([
  [ModuleKind.CommonJS, "CommonJS"],
  [ModuleKind.ESNext, "ESNext"],
  [ModuleKind.Node16, "Node16"],
  [ModuleKind.NodeNext, "Node16"],
]);

/** @hime5 vite-plus-adopt.typescript-files.script-kinds */
const SCRIPT_KINDS: ReadonlySet<unknown> = new Set(Rec.values(ScriptKind));

const resolutionNameOf = (kind: number | undefined): ModeOptions["moduleResolution"] =>
  Option.fromNullishOr(kind).pipe(
    Option.flatMapNullishOr((value) => RESOLUTION_NAMES.get(value)),
    Option.getOrElse((): ModeOptions["moduleResolution"] => "Node10"),
  );

const moduleNameOf = (kind: number | undefined): ModeOptions["module"] =>
  Option.fromNullishOr(kind).pipe(
    Option.flatMapNullishOr((value) => MODULE_NAMES.get(value)),
    Option.getOrElse((): ModeOptions["module"] => EMIT_MODULE_KIND.CommonJS),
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

/** @hime5 vite-plus-adopt.typescript-files.file-functions */
export const fileFunctions = { bindSourceFile, createSourceFile, getModeForUsageLocation };
