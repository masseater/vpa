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
import {
  EMIT_MODULE_KIND,
  Extension,
  fileExtensionIsOneOf,
} from "#/typescript/resolution/index.ts";
import type {
  EmitModuleKind,
  ResolutionKind,
  ResolutionMode,
} from "#/typescript/resolution/index.ts";
import { impliedNodeFormatOf, packageJsonScopeOf } from "#/typescript/source-file.ts";

/** @hime5 vpa-attw.module-mode.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa-attw.module-mode.mode-options */
export interface ModeOptions {
  readonly moduleResolution: ResolutionKind;
  readonly module: EmitModuleKind;
}

/** @hime5 vpa-attw.module-mode.single */
const SINGLE = 1;

/** @hime5 vpa-attw.module-mode.resolution-modes */
const RESOLUTION_MODES: ReadonlyMap<string, ResolutionMode> = new Map([
  ["import", "ESNext"],
  ["require", "CommonJS"],
]);

const resolutionModeOf = (text: string): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(RESOLUTION_MODES.get(text));

const isTypeOnlyImport = (clause: Node | undefined): boolean =>
  Option.fromNullishOr(clause).pipe(
    Option.filter((node) => isImportClause(node)),
    Option.exists((node) => node.phaseModifier === SyntaxKind.TypeKeyword),
  );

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

/** @hime5 vpa-attw.module-mode.type-only-statement */
type TypeOnlyStatement = ExportDeclaration | ImportDeclaration | JSDocImportTag;

const isTypeOnlyExport = (node: Node): node is ExportDeclaration =>
  isExportDeclaration(node) && node.isTypeOnly;

const isImportStatement = (node: Node): node is ImportDeclaration | JSDocImportTag =>
  isImportDeclaration(node) || isJSDocImportTag(node);

const isTypeOnlyImportStatement = (node: Node): node is ImportDeclaration | JSDocImportTag =>
  isImportStatement(node) && isTypeOnlyImport(node.importClause);

const isTypeOnlyStatement = (node: Node): node is TypeOnlyStatement =>
  isTypeOnlyExport(node) || isTypeOnlyImportStatement(node);

const typeOnlyOverride = (usage: Node): Option.Option<ResolutionMode> =>
  Option.liftPredicate(usage.parent, isTypeOnlyStatement).pipe(
    Option.flatMap((statement) => resolutionModeOverride(statement.attributes)),
  );

const importTypeOverride = (usage: Node): Option.Option<ResolutionMode> =>
  Option.fromNullishOr(usage.parent.parent).pipe(
    Option.filter((node) => isImportTypeNode(node)),
    Option.flatMap((node) => resolutionModeOverride(node.attributes)),
  );

const importSyntaxAffectsModuleResolution = (options: ModeOptions): boolean =>
  options.moduleResolution !== "Node10";

/** @hime5 vpa-attw.module-mode.explicit-format */
interface ExplicitFormat {
  readonly format: ResolutionMode;
  readonly scopeType: string;
  readonly extensions: readonly string[];
}

/** @hime5 vpa-attw.module-mode.explicit-formats */
const EXPLICIT_FORMATS: readonly ExplicitFormat[] = [
  {
    format: EMIT_MODULE_KIND.CommonJS,
    scopeType: "commonjs",
    extensions: [Extension.Cjs, Extension.Cts],
  },
  {
    format: EMIT_MODULE_KIND.ESNext,
    scopeType: "module",
    extensions: [Extension.Mjs, Extension.Mts],
  },
];

const declaresFormat = (
  sourceFile: SourceFile,
  scopeType: Option.Option<unknown>,
  explicit: ExplicitFormat,
): boolean =>
  Option.contains(scopeType, explicit.scopeType) ||
  fileExtensionIsOneOf(sourceFile.fileName, explicit.extensions);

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

const impliedNodeFormatForEmit = (
  sourceFile: SourceFile,
  options: ModeOptions,
): Option.Option<ResolutionMode> => {
  const implied = impliedNodeFormatOf(sourceFile);
  if (options.module === EMIT_MODULE_KIND.Node16) {
    return implied;
  }
  return explicitFormatOf(sourceFile, implied);
};

const emitModuleFormat = (sourceFile: SourceFile, options: ModeOptions): EmitModuleKind =>
  impliedNodeFormatForEmit(sourceFile, options).pipe(Option.getOrElse(() => options.module));

const walkUpParentheses = (node: Node): Node => {
  let current = node;
  while (isParenthesizedExpression(current)) {
    current = current.parent;
  }
  return current;
};

const isRequireCall = (node: Node): boolean =>
  isCallExpression(node) &&
  isIdentifier(node.expression) &&
  node.expression.text === "require" &&
  node.arguments.length === SINGLE;

const isImportCall = (node: Node): boolean =>
  isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword;

const importCallMode = (sourceFile: SourceFile, options: ModeOptions): ResolutionMode => {
  if (
    options.module !== EMIT_MODULE_KIND.Node16 &&
    emitModuleFormat(sourceFile, options) === EMIT_MODULE_KIND.CommonJS
  ) {
    return EMIT_MODULE_KIND.CommonJS;
  }
  return EMIT_MODULE_KIND.ESNext;
};

const isCommonJsSyntax = (container: Node, usage: Node): boolean =>
  isImportEqualsDeclaration(container.parent) || isRequireCall(usage.parent);

const emitSyntaxForUsage = (
  sourceFile: SourceFile,
  usage: Node,
  options: ModeOptions,
): Option.Option<ResolutionMode> => {
  const container = walkUpParentheses(usage.parent);
  if (isCommonJsSyntax(container, usage)) {
    return Option.some(EMIT_MODULE_KIND.CommonJS);
  }
  if (isImportCall(container)) {
    return Option.some(importCallMode(sourceFile, options));
  }
  return Option.liftPredicate(
    emitModuleFormat(sourceFile, options),
    (format): format is ResolutionMode => format !== EMIT_MODULE_KIND.Node16,
  );
};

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
