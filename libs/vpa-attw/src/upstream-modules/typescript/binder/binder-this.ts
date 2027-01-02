import { Option, Predicate } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type { BinaryExpression, Node } from "tsrs/ast";
import { isSourceFile } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { dual2 } from "#/upstream-modules/typescript/dual.ts";
import { NO_FLAGS, combineFlags } from "#/upstream-modules/typescript/flags.ts";

import { variableInitializer } from "./binder-cjs.ts";
import { declareExport, declareSourceFileMember } from "./binder-declarations.ts";
import type { Declared, FileBinding, SymbolFlagPair } from "./binder-declarations.ts";
import { isAccessExpression, isDynamicElementAccess, isThisKeyword } from "./binder-syntax.ts";

const THIS_CONTAINER_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.FunctionExpression,
  SyntaxKind.ModuleDeclaration,
  SyntaxKind.ClassStaticBlockDeclaration,
  SyntaxKind.PropertyDeclaration,
  SyntaxKind.PropertySignature,
  SyntaxKind.MethodDeclaration,
  SyntaxKind.MethodSignature,
  SyntaxKind.Constructor,
  SyntaxKind.GetAccessor,
  SyntaxKind.SetAccessor,
  SyntaxKind.CallSignature,
  SyntaxKind.ConstructSignature,
  SyntaxKind.IndexSignature,
  SyntaxKind.EnumDeclaration,
  SyntaxKind.SourceFile,
]);

/** @hime5 vpa-attw.binder-this.this-property-export */
const THIS_PROPERTY_EXPORT: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.Property, SymbolFlags.ExportValue),
  excludes: NO_FLAGS,
};

/** @hime5 vpa-attw.binder-this.this-property-local */
const THIS_PROPERTY_LOCAL: SymbolFlagPair = {
  includes: SymbolFlags.FunctionScopedVariable,
  excludes: SymbolFlags.FunctionScopedVariableExcludes,
};

const thisContainerIsFile = (node: Node): boolean => {
  let current = node.parent;
  while (!THIS_CONTAINER_KINDS.has(current.kind)) {
    current = current.parent;
  }
  return isSourceFile(current);
};

export const bindThisPropertyAssignment = dual2(
  (binding: FileBinding, node: BinaryExpression): Declared => {
    if (!thisContainerIsFile(node) || isDynamicElementAccess(node.left)) {
      return Option.none();
    }
    if (Predicate.isNotUndefined(binding.commonJsModuleIndicator)) {
      return Option.some(declareExport(binding, node, THIS_PROPERTY_EXPORT));
    }
    return Option.some(declareSourceFileMember(binding, node, THIS_PROPERTY_LOCAL));
  },
);

export const isThisInitialized = dual2(
  (binding: FileBinding, node: BinaryExpression): boolean =>
    isAccessExpression(node.left) &&
    variableInitializer(binding, node.left.expression).pipe(Option.exists(isThisKeyword)),
);
