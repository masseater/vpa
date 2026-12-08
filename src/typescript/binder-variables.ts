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

/**
 * A declaration the binder treats as a variable: a variable declaration or an element of a
 * destructuring pattern.
 */
export type VariableLike = VariableDeclaration | BindingElement;

/**
 * Symbol flags declared and excluded by a let, const or catch variable.
 * @hime5 vite-plus-adopt.binder-variables.block-variable
 */
const BLOCK_VARIABLE: SymbolFlagPair = {
  includes: SymbolFlags.BlockScopedVariable,
  excludes: SymbolFlags.BlockScopedVariableExcludes,
};

/**
 * Symbol flags declared and excluded by a var variable, scoped to its function.
 * @hime5 vite-plus-adopt.binder-variables.function-variable
 */
const FUNCTION_VARIABLE: SymbolFlagPair = {
  includes: SymbolFlags.FunctionScopedVariable,
  excludes: SymbolFlags.FunctionScopedVariableExcludes,
};

/**
 * Tells whether a declaration name is a destructuring pattern, whose elements are bound separately.
 */
const isBindingPattern = (node: Node | undefined): boolean =>
  Predicate.isNotUndefined(node) && (isObjectBindingPattern(node) || isArrayBindingPattern(node));

/**
 * Tells whether a node was synthesized by reparsing JSDoc, so it stands for a type written in a
 * comment.
 */
export const isReparsed = (node: Node): boolean => hasFlag(node.flags, NodeFlags.Reparsed);

/**
 * Tells whether a binding belongs to a let or const list or a catch clause, so it lives in its
 * block.
 */
const isBlockOrCatchScoped = (node: Node): boolean => {
  const declaration = declarationOfBinding(node);
  return (
    isVariableDeclaration(declaration) &&
    (isCatchClause(declaration.parent) ||
      (isVariableDeclarationList(declaration.parent) &&
        hasFlag(declaration.parent.flags, NodeFlags.BlockScoped)))
  );
};

/**
 * Tells whether a binding comes from a parameter, which the function's own scope already declares.
 */
const isParameterBinding = (node: Node): boolean =>
  isParameterDeclaration(declarationOfBinding(node));

/**
 * Tells whether a variable carries a type from a JSDoc type tag, which stops it from being a
 * require alias.
 */
const hasJSDocTypeTag = (node: VariableLike): boolean =>
  isVariableDeclaration(node) && Option.exists(Option.fromNullishOr(node.type), isReparsed);

/** Tells whether a variable is initialized by a require call, possibly through property access. */
const isRequireInitialized = (node: Node): boolean =>
  isVariableDeclaration(node) &&
  Option.exists(Option.fromNullishOr(node.initializer), (initializer) =>
    isRequireCall(leftmostRoot(initializer), true),
  );

/**
 * Finds the variable declaration that owns a binding, climbing from a destructuring element to its
 * declaration.
 */
const possibleDeclarationOf = (node: VariableLike): Node => {
  if (isVariableDeclaration(node)) {
    return node;
  }
  return node.parent.parent;
};

/**
 * Tells whether a JavaScript variable assigned from require should be bound as an import alias, as
 * TypeScript does.
 */
const isRequireAlias = (binding: FileBinding, node: VariableLike): boolean =>
  binding.isJs &&
  isRequireInitialized(possibleDeclarationOf(node)) &&
  !hasJSDocTypeTag(node) &&
  !hasExportModifier(node);

/** Declares a variable-like node's symbol in a scope. */
type VariableBinder = FlagBinder<VariableLike>;

/** Declares a require-initialized JavaScript variable as an alias in its container. */
const bindRequireAlias: VariableBinder = inContainer(ALIAS);

/** Declares a let, const or catch variable in its enclosing block. */
const bindBlockVariable: VariableBinder = inBlock(BLOCK_VARIABLE);

/**
 * Declares a var variable in its function container, leaving parameter bindings to the function.
 */
const bindFunctionVariable: VariableBinder = (binding, node, scope) => {
  if (!isParameterBinding(node)) {
    inContainer(FUNCTION_VARIABLE)(binding, node, scope);
  }
};

/**
 * Picks how a variable is declared: as a require alias, a block variable or a function variable.
 */
const variableBinderFor = (binding: FileBinding, node: VariableLike): VariableBinder => {
  if (isRequireAlias(binding, node)) {
    return bindRequireAlias;
  }
  if (isBlockOrCatchScoped(node)) {
    return bindBlockVariable;
  }
  return bindFunctionVariable;
};

/**
 * Declares the symbol of a variable or destructuring element with the scope rules its declaration
 * implies.
 */
export const bindVariable = dual3(
  (binding: FileBinding, node: VariableLike, scope: Scope): void => {
    if (!isBindingPattern(node.name)) {
      variableBinderFor(binding, node)(binding, node, scope);
    }
  },
);
