import { Option, Predicate } from "effect";
import { NodeFlags } from "tsrs/ast";
import type { BindingElement, Node, VariableDeclaration } from "tsrs/ast";
import {
  isArrayBindingPattern,
  isCatchClause,
  isObjectBindingPattern,
  isParameterDeclaration,
  isVariableDeclaration,
  isVariableDeclarationList,
} from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { dual3 } from "#/dual.ts";

import { ALIAS, inBlock, inContainer } from "./binder-declarations.ts";
import type { FileBinding, FlagBinder, Scope, SymbolFlagPair } from "./binder-declarations.ts";
import { declarationOfBinding, hasExportModifier } from "./binder-names.ts";
import { isRequireCall, leftmostRoot } from "./binder-syntax.ts";
import { hasFlag } from "./flags.ts";

export type VariableLike = VariableDeclaration | BindingElement;

/** @hime5 vite-plus-adopt.binder-variables.block-variable Symbol flags declared and excluded by a let, const or catch variable. */
const BLOCK_VARIABLE: SymbolFlagPair = {
  includes: SymbolFlags.BlockScopedVariable,
  excludes: SymbolFlags.BlockScopedVariableExcludes,
};

/** @hime5 vite-plus-adopt.binder-variables.function-variable Symbol flags declared and excluded by a var variable, scoped to its function. */
const FUNCTION_VARIABLE: SymbolFlagPair = {
  includes: SymbolFlags.FunctionScopedVariable,
  excludes: SymbolFlags.FunctionScopedVariableExcludes,
};

const isBindingPattern = (node: Node | undefined): boolean =>
  Predicate.isNotUndefined(node) && (isObjectBindingPattern(node) || isArrayBindingPattern(node));

export const isReparsed = (node: Node): boolean => hasFlag(node.flags, NodeFlags.Reparsed);

const isBlockOrCatchScoped = (node: Node): boolean => {
  const declaration = declarationOfBinding(node);
  return (
    isVariableDeclaration(declaration) &&
    (isCatchClause(declaration.parent) ||
      (isVariableDeclarationList(declaration.parent) &&
        hasFlag(declaration.parent.flags, NodeFlags.BlockScoped)))
  );
};

const isParameterBinding = (node: Node): boolean =>
  isParameterDeclaration(declarationOfBinding(node));

const hasJSDocTypeTag = (node: VariableLike): boolean =>
  isVariableDeclaration(node) && Option.exists(Option.fromNullishOr(node.type), isReparsed);

const isRequireInitialized = (node: Node): boolean =>
  isVariableDeclaration(node) &&
  Option.exists(Option.fromNullishOr(node.initializer), (initializer) =>
    isRequireCall(leftmostRoot(initializer), true),
  );

const possibleDeclarationOf = (node: VariableLike): Node => {
  if (isVariableDeclaration(node)) {
    return node;
  }
  return node.parent.parent;
};

const isRequireAlias = (binding: FileBinding, node: VariableLike): boolean =>
  binding.isJs &&
  isRequireInitialized(possibleDeclarationOf(node)) &&
  !hasJSDocTypeTag(node) &&
  !hasExportModifier(node);

type VariableBinder = FlagBinder<VariableLike>;

const bindRequireAlias: VariableBinder = inContainer(ALIAS);

const bindBlockVariable: VariableBinder = inBlock(BLOCK_VARIABLE);

const bindFunctionVariable: VariableBinder = (binding, node, scope) => {
  if (!isParameterBinding(node)) {
    inContainer(FUNCTION_VARIABLE)(binding, node, scope);
  }
};

const variableBinderFor = (binding: FileBinding, node: VariableLike): VariableBinder => {
  if (isRequireAlias(binding, node)) {
    return bindRequireAlias;
  }
  if (isBlockOrCatchScoped(node)) {
    return bindBlockVariable;
  }
  return bindFunctionVariable;
};

export const bindVariable = dual3(
  (binding: FileBinding, node: VariableLike, scope: Scope): void => {
    if (!isBindingPattern(node.name)) {
      variableBinderFor(binding, node)(binding, node, scope);
    }
  },
);
