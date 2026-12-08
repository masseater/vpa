import { Array as Arr, Option, Function as Fn } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type {
  ExportDeclaration,
  ImportDeclaration,
  JSDocImportTag,
  Node,
  SourceFile,
} from "tsrs/ast";
import {
  isCallExpression,
  isExportDeclaration,
  isIdentifier,
  isImportAttributes,
  isImportClause,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isImportTypeNode,
  isJSDocImportTag,
  isParenthesizedExpression,
  isStringLiteralLikeNode,
} from "tsrs/ast/is";

import { dual3 } from "#/dual.ts";

import { fileExtensionIsOneOf } from "./extensions.ts";
import type { EmitModuleKind, ResolutionKind, ResolutionMode } from "./resolution-types.ts";
import { impliedNodeFormatOf, packageJsonScopeOf } from "./source-file.ts";

/**
 * Argument count that marks a call of a dual function as data first.
 * @hime5 vite-plus-adopt.module-mode.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Compiler settings that decide whether an import resolves as ESM or CommonJS. */
export interface ModeOptions {
  readonly moduleResolution: ResolutionKind;
  readonly module: EmitModuleKind;
}

/**
 * Count of exactly one, used for a lone resolution-mode attribute and a one-argument require call.
 * @hime5 vite-plus-adopt.module-mode.single
 */
const SINGLE = 1;

/**
 * Values of the resolution-mode import attribute and the module format each selects.
 * @hime5 vite-plus-adopt.module-mode.resolution-modes
 */
const RESOLUTION_MODES: ReadonlyMap<string, ResolutionMode> = new Map([
  ["import", "ESNext"],
  ["require", "CommonJS"],
]);

/** Module format named by a resolution-mode attribute value. */
const resolutionModeOf = (text: string): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(RESOLUTION_MODES.get(text));

/** Tells whether an import clause is written with import type. */
const isTypeOnlyImport = (clause: Node | undefined): boolean =>
  Option.fromNullishOr(clause).pipe(
    Option.filter((node) => isImportClause(node)),
    Option.exists((node) => node.phaseModifier === SyntaxKind.TypeKeyword),
  );

/** Format forced by an import's attributes when they hold only a resolution-mode entry. */
const resolutionModeOverride = (attributes: Node | undefined): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(attributes).pipe(
    Option.filter((node) => isImportAttributes(node)),
    Option.map((node) => node.attributes),
    Option.filter((elements) => elements.length === SINGLE),
    Option.flatMap((elements) => Arr.head(elements)),
    Option.filter(
      (element) => isStringLiteralLikeNode(element.name) && element.name.text === "resolution-mode",
    ),
    Option.flatMap((element) =>
      Option.liftPredicate(element.value, (value) => isStringLiteralLikeNode(value)),
    ),
    Option.flatMap((value) => resolutionModeOf(value.text)),
  );

/**
 * Import or export statements that can be written type-only and carry a resolution-mode override.
 */
type TypeOnlyStatement = ExportDeclaration | ImportDeclaration | JSDocImportTag;

/** Tells whether a node is an export type declaration. */
const isTypeOnlyExport = (node: Node): node is ExportDeclaration =>
  isExportDeclaration(node) && node.isTypeOnly;

/** Tells whether a node is an import declaration or a JSDoc @import tag. */
const isImportStatement = (node: Node): node is ImportDeclaration | JSDocImportTag =>
  isImportDeclaration(node) || isJSDocImportTag(node);

/** Tells whether an import declaration or JSDoc @import is type-only. */
const isTypeOnlyImportStatement = (node: Node): node is ImportDeclaration | JSDocImportTag =>
  isImportStatement(node) && isTypeOnlyImport(node.importClause);

/** Tells whether a node is a type-only import or export that may override resolution mode. */
const isTypeOnlyStatement = (node: Node): node is TypeOnlyStatement =>
  isTypeOnlyExport(node) || isTypeOnlyImportStatement(node);

/** Format a type-only import or export around a specifier forces through its attributes. */
const typeOnlyOverride = (usage: Node): Option.Option<ResolutionMode> =>
  Option.liftPredicate(usage.parent, isTypeOnlyStatement).pipe(
    Option.flatMap((statement) => resolutionModeOverride(statement.attributes)),
  );

/** Format an import("...") type expression forces through its attributes. */
const importTypeOverride = (usage: Node): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(usage.parent.parent).pipe(
    Option.filter((node) => isImportTypeNode(node)),
    Option.flatMap((node) => resolutionModeOverride(node.attributes)),
  );

/** Tells whether module resolution distinguishes import from require, which node10 does not. */
const importSyntaxAffectsModuleResolution = (options: ModeOptions): boolean =>
  options.moduleResolution !== "Node10";

/** A module format with the package type value and extensions that declare it explicitly. */
interface ExplicitFormat {
  readonly format: ResolutionMode;
  readonly scopeType: string;
  readonly extensions: readonly string[];
}

/**
 * Package type values and file extensions that pin a file to CommonJS or ESM.
 * @hime5 vite-plus-adopt.module-mode.explicit-formats
 */
const EXPLICIT_FORMATS: readonly ExplicitFormat[] = [
  { format: "CommonJS", scopeType: "commonjs", extensions: [".cjs", ".cts"] },
  { format: "ESNext", scopeType: "module", extensions: [".mjs", ".mts"] },
];

/** Tells whether a file's package type or extension states a given format. */
const declaresFormat = (
  sourceFile: SourceFile,
  scopeType: Option.Option<unknown>,
  explicit: ExplicitFormat,
): boolean =>
  Option.contains(scopeType, explicit.scopeType) ||
  fileExtensionIsOneOf(sourceFile.fileName, explicit.extensions);

/** Implied format of a file kept only when its package type or extension states it. */
const explicitFormatOf = (
  sourceFile: SourceFile,
  implied: Option.Option<ResolutionMode>,
): Option.Option<ResolutionMode> => {
  const scopeType = packageJsonScopeOf(sourceFile).pipe(
    Option.map((scope) => scope.contents.packageJsonContent["type"]),
  );
  return Arr.findFirst(
    EXPLICIT_FORMATS,
    (explicit) =>
      Option.contains(implied, explicit.format) && declaresFormat(sourceFile, scopeType, explicit),
  ).pipe(Option.map((explicit) => explicit.format));
};

/**
 * Format a file is emitted in: its implied format under node16, otherwise only an explicitly
 * declared one.
 */
const impliedNodeFormatForEmit = (
  sourceFile: SourceFile,
  options: ModeOptions,
): Option.Option<ResolutionMode> => {
  const implied = impliedNodeFormatOf(sourceFile);
  if (options.module === "Node16") {
    return implied;
  }
  return explicitFormatOf(sourceFile, implied);
};

/** Module system a file's output uses, falling back to the module compiler option. */
const emitModuleFormat = (sourceFile: SourceFile, options: ModeOptions): EmitModuleKind =>
  impliedNodeFormatForEmit(sourceFile, options).pipe(Option.getOrElse(() => options.module));

/** Skips enclosing parentheses to the expression that really contains a node. */
const walkUpParentheses = (node: Node): Node => {
  let current = node;
  while (isParenthesizedExpression(current)) {
    current = current.parent;
  }
  return current;
};

/** Tells whether a node is a require call with one argument. */
const isRequireCall = (node: Node): boolean =>
  isCallExpression(node) &&
  isIdentifier(node.expression) &&
  node.expression.text === "require" &&
  node.arguments.length === SINGLE;

/** Tells whether a node is a dynamic import() call. */
const isImportCall = (node: Node): boolean =>
  isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword;

/**
 * Format a dynamic import resolves in, CommonJS only when the file itself emits as CommonJS outside
 * node16.
 */
const importCallMode = (sourceFile: SourceFile, options: ModeOptions): ResolutionMode => {
  if (options.module !== "Node16" && emitModuleFormat(sourceFile, options) === "CommonJS") {
    return "CommonJS";
  }
  return "ESNext";
};

/** Tells whether a specifier sits in an import = require or a require call. */
const isCommonJsSyntax = (container: Node, usage: Node): boolean =>
  isImportEqualsDeclaration(container.parent) || isRequireCall(usage.parent);

/** Format implied by the syntax around a specifier and the file's emit format. */
const emitSyntaxForUsage = (
  sourceFile: SourceFile,
  usage: Node,
  options: ModeOptions,
): Option.Option<ResolutionMode> => {
  const container = walkUpParentheses(usage.parent);
  if (isCommonJsSyntax(container, usage)) {
    return Option.some("CommonJS");
  }
  if (isImportCall(container)) {
    return Option.some(importCallMode(sourceFile, options));
  }
  return Option.liftPredicate(
    emitModuleFormat(sourceFile, options),
    (format): format is ResolutionMode => format !== "Node16",
  );
};

/**
 * ESM or CommonJS mode a module specifier resolves in, as the TypeScript compiler's function of the
 * same role decides it.
 */
export const getModeForUsageLocation = dual3(
  (sourceFile: SourceFile, usage: Node, options: ModeOptions): Option.Option<ResolutionMode> =>
    typeOnlyOverride(usage).pipe(
      Option.orElse(() => importTypeOverride(usage)),
      Option.orElse(() =>
        Option.liftPredicate(options, importSyntaxAffectsModuleResolution).pipe(
          Option.flatMap(() => emitSyntaxForUsage(sourceFile, usage, options)),
        ),
      ),
    ),
);

/** Resolution mode a file's references use when nothing at the reference overrides it. */
export const getDefaultResolutionModeForFile: {
  (options: ModeOptions): (sourceFile: SourceFile) => Option.Option<ResolutionMode>;
  (sourceFile: SourceFile, options: ModeOptions): Option.Option<ResolutionMode>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (sourceFile: SourceFile, options: ModeOptions): Option.Option<ResolutionMode> =>
    Option.liftPredicate(options, importSyntaxAffectsModuleResolution).pipe(
      Option.flatMap(() => impliedNodeFormatForEmit(sourceFile, options)),
    ),
);
