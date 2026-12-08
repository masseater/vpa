import { Option, Predicate, Function as Fn } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type { BinaryExpression, Node } from "tsrs/ast";
import { isSourceFile } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { variableInitializer } from "./binder-cjs.ts";
import { declareExport, declareSourceFileMember } from "./binder-declarations.ts";
import type { FileBinding, SymbolFlagPair } from "./binder-declarations.ts";
import { isAccessExpression, isDynamicElementAccess, isThisKeyword } from "./binder-syntax.ts";
import { EMPTY, combineFlags } from "./flags.ts";

/** @hime5 vite-plus-adopt.binder-this.data-first-arity Argument count at which the dual helpers take the binding first instead of returning a curried function. */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.binder-this.this-container-kinds Syntax kinds that give `this` a new meaning, used to find what a `this` refers to. */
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

/** @hime5 vite-plus-adopt.binder-this.this-property-export Symbol flags of a top-level `this.x` assignment in a CommonJS file, which exports a value. */
const THIS_PROPERTY_EXPORT: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.Property, SymbolFlags.ExportValue),
  excludes: EMPTY,
};

/** @hime5 vite-plus-adopt.binder-this.this-property-local Symbol flags of a top-level `this.x` assignment in a script, which declares a global variable. */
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

export const bindThisPropertyAssignment: {
  (node: BinaryExpression): (binding: FileBinding) => void;
  (binding: FileBinding, node: BinaryExpression): void;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, node: BinaryExpression): void => {
  if (!thisContainerIsFile(node) || isDynamicElementAccess(node.left)) {
    return;
  }
  if (Predicate.isNotUndefined(binding.commonJsModuleIndicator)) {
    declareExport(binding, node, THIS_PROPERTY_EXPORT);
    return;
  }
  declareSourceFileMember(binding, node, THIS_PROPERTY_LOCAL);
});

export const isThisInitialized: {
  (node: BinaryExpression): (binding: FileBinding) => boolean;
  (binding: FileBinding, node: BinaryExpression): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (binding: FileBinding, node: BinaryExpression): boolean =>
    isAccessExpression(node.left) &&
    variableInitializer(binding, node.left.expression).pipe(Option.exists(isThisKeyword)),
);
