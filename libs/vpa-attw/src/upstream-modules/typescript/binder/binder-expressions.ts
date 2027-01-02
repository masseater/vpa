import { Function as Fn, Option, Predicate } from "effect";
import type { BinaryExpression, CallExpression, Node } from "tsrs/ast";
import { isBinaryExpression, isCallExpression } from "tsrs/ast/is";

import { AssignmentKind, getAssignmentDeclarationKind } from "./binder-assignment.ts";
import type { AssignmentDeclarationKind } from "./binder-assignment.ts";
import {
  bindExportsPropertyAssignment,
  bindObjectDefinePropertyExport,
  setCommonJsModuleIndicator,
} from "./binder-cjs.ts";
import type { Declared, FileBinding, NodeBinder, Scope } from "./binder-declarations.ts";
import {
  bindObjectDefinePropertyAssignment,
  bindSpecialPropertyAssignment,
} from "./binder-expando.ts";
import { bindModuleExportsAccess, bindModuleExportsAssignment } from "./binder-module-exports.ts";
import { isRequireCall } from "./binder-syntax.ts";
import { bindThisPropertyAssignment, isThisInitialized } from "./binder-this.ts";

/** @hime5 vpa-attw.binder-expressions.expression-arity */
const EXPRESSION_ARITY = 3;

const isThisAliasAssignment: (
  binding: FileBinding,
  node: BinaryExpression,
  scope: Scope,
) => boolean = (binding, node, scope) =>
  binding.isJs && scope.blockIsFile && isThisInitialized(binding, node);

const bindPropertyAssignment: NodeBinder<BinaryExpression> = (binding, node, scope) => {
  if (isThisAliasAssignment(binding, node, scope)) {
    return bindThisPropertyAssignment(binding, node);
  }
  return bindSpecialPropertyAssignment(binding, node, scope);
};

/** @hime5 vpa-attw.binder-expressions.binary-binders */
const BINARY_BINDERS: ReadonlyMap<
  AssignmentDeclarationKind,
  NodeBinder<BinaryExpression>
> = new Map([
  [
    AssignmentKind.ExportsProperty,
    (binding, node, scope): Declared => bindExportsPropertyAssignment(binding, node, scope),
  ],
  [
    AssignmentKind.ModuleExports,
    (binding, node, scope): Declared => bindModuleExportsAssignment(binding, node, scope),
  ],
  [
    AssignmentKind.ThisProperty,
    (binding, node): Declared => bindThisPropertyAssignment(binding, node),
  ],
  [AssignmentKind.Property, bindPropertyAssignment],
]);

/** @hime5 vpa-attw.binder-expressions.call-binders */
const CALL_BINDERS: ReadonlyMap<AssignmentDeclarationKind, NodeBinder<CallExpression>> = new Map([
  [AssignmentKind.ObjectDefinePropertyExports, bindObjectDefinePropertyExport],
  [AssignmentKind.ObjectDefinePropertyValue, bindObjectDefinePropertyAssignment],
]);

const bindBinaryExpression: NodeBinder<BinaryExpression> = (binding, node, scope) => {
  const binder = BINARY_BINDERS.get(getAssignmentDeclarationKind(node, binding.isJs));
  if (Predicate.isNotUndefined(binder)) {
    return binder(binding, node, scope);
  }
  return Option.none();
};

const marksCommonJsModule = (binding: FileBinding, node: CallExpression): boolean =>
  binding.isJs &&
  Predicate.isUndefined(binding.commonJsModuleIndicator) &&
  isRequireCall(node, false);

const bindCallExpression: NodeBinder<CallExpression> = (binding, node, scope) => {
  const kind = getAssignmentDeclarationKind(node, binding.isJs);
  const binder = CALL_BINDERS.get(kind);
  if (Predicate.isNotUndefined(binder)) {
    return binder(binding, node, scope);
  }
  if (kind === AssignmentKind.None && marksCommonJsModule(binding, node)) {
    setCommonJsModuleIndicator(binding, node);
    return Option.fromUndefinedOr(binding.symbol);
  }
  return Option.none();
};

export const bindExpression: {
  (node: Node, scope: Scope): (binding: FileBinding) => Declared;
  (binding: FileBinding, node: Node, scope: Scope): Declared;
} = Fn.dual(EXPRESSION_ARITY, (binding: FileBinding, node: Node, scope: Scope): Declared => {
  if (isBinaryExpression(node)) {
    return bindBinaryExpression(binding, node, scope);
  }
  if (isCallExpression(node)) {
    return bindCallExpression(binding, node, scope);
  }
  return bindModuleExportsAccess(binding, node, scope);
});
