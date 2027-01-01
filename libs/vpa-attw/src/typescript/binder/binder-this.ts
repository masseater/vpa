import { Option, Predicate } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type { BinaryExpression, Node } from "tsrs/ast";
import { isSourceFile } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { dual2 } from "#/typescript/dual.ts";
import { EMPTY, combineFlags } from "#/typescript/flags.ts";

import { variableInitializer } from "./binder-cjs.ts";
import { declareExport, declareSourceFileMember } from "./binder-declarations.ts";
import type { FileBinding, SymbolFlagPair } from "./binder-declarations.ts";
import { isAccessExpression, isDynamicElementAccess, isThisKeyword } from "./binder-syntax.ts";

/** @hime5 vpa-attw.binder-this.this-container-kinds */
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
  excludes: EMPTY,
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
  (binding: FileBinding, node: BinaryExpression): void => {
    if (!thisContainerIsFile(node) || isDynamicElementAccess(node.left)) {
      return;
    }
    if (Predicate.isNotUndefined(binding.commonJsModuleIndicator)) {
      declareExport(binding, node, THIS_PROPERTY_EXPORT);
      return;
    }
    declareSourceFileMember(binding, node, THIS_PROPERTY_LOCAL);
  },
);

export const isThisInitialized = dual2(
  (binding: FileBinding, node: BinaryExpression): boolean =>
    isAccessExpression(node.left) &&
    variableInitializer(binding, node.left.expression).pipe(Option.exists(isThisKeyword)),
);
