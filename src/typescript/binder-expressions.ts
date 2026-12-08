import { Function as Fn, Predicate } from "effect";
import type { BinaryExpression, CallExpression, Node } from "tsrs/ast";
import { isBinaryExpression, isCallExpression } from "tsrs/ast/is";

import { AssignmentKind, getAssignmentDeclarationKind } from "./binder-assignment.ts";
import type { AssignmentDeclarationKind } from "./binder-assignment.ts";
import {
  bindExportsPropertyAssignment,
  bindObjectDefinePropertyExport,
  setCommonJsModuleIndicator,
} from "./binder-cjs.ts";
import type { FileBinding, Scope } from "./binder-declarations.ts";
import {
  bindObjectDefinePropertyAssignment,
  bindSpecialPropertyAssignment,
} from "./binder-expando.ts";
import { bindModuleExportsAccess, bindModuleExportsAssignment } from "./binder-module-exports.ts";
import { isRequireCall } from "./binder-syntax.ts";
import { bindThisPropertyAssignment, isThisInitialized } from "./binder-this.ts";

/**
 * Argument count at which the expression binder is called data-first rather than curried.
 * @hime5 vite-plus-adopt.binder-expressions.expression-arity
 */
const EXPRESSION_ARITY = 3;

/** Declares the symbols that one kind of expression introduces in its file. */
type ExpressionBinder<Bound extends Node> = (
  binding: FileBinding,
  node: Bound,
  scope: Scope,
) => void;

/**
 * Tells whether a top-level JavaScript assignment goes through this used as an alias of the module.
 */
const isThisAliasAssignment: (
  binding: FileBinding,
  node: BinaryExpression,
  scope: Scope,
) => boolean = (binding, node, scope) =>
  binding.isJs && scope.blockIsFile && isThisInitialized(binding, node);

/**
 * Binds an assignment to a property, either through a this alias of the module or as an expando
 * property.
 */
const bindPropertyAssignment: ExpressionBinder<BinaryExpression> = (binding, node, scope) => {
  if (isThisAliasAssignment(binding, node, scope)) {
    bindThisPropertyAssignment(binding, node);
    return;
  }
  bindSpecialPropertyAssignment(binding, node, scope);
};

/**
 * Which binder handles each kind of declaring assignment, such as exports.x, module.exports, this.x
 * or expando properties.
 * @hime5 vite-plus-adopt.binder-expressions.binary-binders
 */
const BINARY_BINDERS: ReadonlyMap<
  AssignmentDeclarationKind,
  ExpressionBinder<BinaryExpression>
> = new Map([
  [
    AssignmentKind.ExportsProperty,
    (binding, node, scope): void => {
      bindExportsPropertyAssignment(binding, node, scope);
    },
  ],
  [
    AssignmentKind.ModuleExports,
    (binding, node, scope): void => {
      bindModuleExportsAssignment(binding, node, scope);
    },
  ],
  [
    AssignmentKind.ThisProperty,
    (binding, node): void => {
      bindThisPropertyAssignment(binding, node);
    },
  ],
  [AssignmentKind.Property, bindPropertyAssignment],
]);

/**
 * Which binder handles each Object.defineProperty call that declares an export or a property.
 * @hime5 vite-plus-adopt.binder-expressions.call-binders
 */
const CALL_BINDERS: ReadonlyMap<
  AssignmentDeclarationKind,
  ExpressionBinder<CallExpression>
> = new Map([
  [AssignmentKind.ObjectDefinePropertyExports, bindObjectDefinePropertyExport],
  [AssignmentKind.ObjectDefinePropertyValue, bindObjectDefinePropertyAssignment],
]);

/** Binds the symbols an assignment declares, according to the kind of declaration it is. */
const bindBinaryExpression: ExpressionBinder<BinaryExpression> = (binding, node, scope) => {
  const binder = BINARY_BINDERS.get(getAssignmentDeclarationKind(node, binding.isJs));
  if (Predicate.isNotUndefined(binder)) {
    binder(binding, node, scope);
  }
};

/** Tells whether a require call is the first in a JavaScript file and so marks it as CommonJS. */
const marksCommonJsModule = (binding: FileBinding, node: CallExpression): boolean =>
  binding.isJs &&
  Predicate.isUndefined(binding.commonJsModuleIndicator) &&
  isRequireCall(node, false);

/**
 * Binds a defineProperty call that declares a symbol, or marks the file as CommonJS on its first
 * require call.
 */
const bindCallExpression: ExpressionBinder<CallExpression> = (binding, node, scope) => {
  const kind = getAssignmentDeclarationKind(node, binding.isJs);
  const binder = CALL_BINDERS.get(kind);
  if (Predicate.isNotUndefined(binder)) {
    binder(binding, node, scope);
    return;
  }
  if (kind === AssignmentKind.None && marksCommonJsModule(binding, node)) {
    setCommonJsModuleIndicator(binding, node);
  }
};

/**
 * Binds the symbols that JavaScript-style declarations in an expression introduce, such as CommonJS
 * exports and expando assignments.
 */
export const bindExpression: {
  (node: Node, scope: Scope): (binding: FileBinding) => void;
  (binding: FileBinding, node: Node, scope: Scope): void;
} = Fn.dual(EXPRESSION_ARITY, (binding: FileBinding, node: Node, scope: Scope): void => {
  if (isBinaryExpression(node)) {
    bindBinaryExpression(binding, node, scope);
    return;
  }
  if (isCallExpression(node)) {
    bindCallExpression(binding, node, scope);
    return;
  }
  bindModuleExportsAccess(binding, node, scope);
});
