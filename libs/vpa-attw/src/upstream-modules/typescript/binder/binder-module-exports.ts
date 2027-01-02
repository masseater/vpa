import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { BinaryExpression, Node } from "tsrs/ast";
import { isObjectLiteralExpression, isShorthandPropertyAssignment } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { dual3 } from "#/upstream-modules/typescript/dual.ts";
import { NO_FLAGS, combineFlags } from "#/upstream-modules/typescript/flags.ts";

import {
  isExportsOrModuleExportsOrAlias,
  lookupSymbolForName,
  setCommonJsModuleIndicator,
} from "./binder-cjs.ts";
import { declare, declareExport } from "./binder-declarations.ts";
import type { Declared, FileBinding, Scope, SymbolFlagPair } from "./binder-declarations.ts";
import {
  getRightMostAssignedExpression,
  isAccessExpression,
  isAliasableExpression,
  isModuleExportsAccessExpression,
} from "./binder-syntax.ts";

const isEmptyObjectLiteral = (node: Node): boolean =>
  isObjectLiteralExpression(node) && !Arr.isReadonlyArrayNonEmpty(node.properties);

/** @hime5 vpa-attw.binder-module-exports.alias-flags */
const MODULE_EXPORTS_ALIAS: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.Alias, SymbolFlags.Assignment),
  excludes: NO_FLAGS,
};

/** @hime5 vpa-attw.binder-module-exports.value-flags */
const MODULE_EXPORTS_VALUE: SymbolFlagPair = {
  includes: combineFlags(
    SymbolFlags.Property,
    SymbolFlags.ExportValue,
    SymbolFlags.ValueModule,
    SymbolFlags.Assignment,
  ),
  excludes: NO_FLAGS,
};

const bindShorthandExports = (binding: FileBinding, assigned: Node): boolean => {
  if (
    !isObjectLiteralExpression(assigned) ||
    !pipe(assigned.properties, Arr.every(isShorthandPropertyAssignment))
  ) {
    return false;
  }
  for (const property of assigned.properties) {
    declareExport(binding, property, MODULE_EXPORTS_ALIAS);
  }
  return true;
};

const isUnboundModuleExportsValue = (binding: FileBinding, assigned: Node, scope: Scope): boolean =>
  isEmptyObjectLiteral(assigned) ||
  (scope.containerIsFile && isExportsOrModuleExportsOrAlias(binding, assigned));

export const bindModuleExportsAssignment = dual3(
  (binding: FileBinding, node: BinaryExpression, scope: Scope): Declared => {
    const assigned = getRightMostAssignedExpression(node.right);
    if (
      !setCommonJsModuleIndicator(binding, node) ||
      isUnboundModuleExportsValue(binding, assigned, scope) ||
      bindShorthandExports(binding, assigned)
    ) {
      return Option.none();
    }
    const flags = Option.getOrElse(
      Option.liftPredicate(MODULE_EXPORTS_ALIAS, () => isAliasableExpression(node.right)),
      () => MODULE_EXPORTS_VALUE,
    );
    const symbol = declareExport(binding, node, flags);
    symbol.setValueDeclaration(node);
    return Option.some(symbol);
  },
);

/** @hime5 vpa-attw.binder-module-exports.module-local-flags */
const MODULE_LOCAL: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.FunctionScopedVariable, SymbolFlags.ModuleExports),
  excludes: SymbolFlags.FunctionScopedVariableExcludes,
};

const shadowsModule = (binding: FileBinding, scope: Scope): boolean =>
  scope.blockIsFile && Option.isSome(lookupSymbolForName(binding, "module"));

const isTrackedModuleExportsAccess = (binding: FileBinding, node: Node): boolean =>
  binding.isJs &&
  Predicate.isNotUndefined(binding.commonJsModuleIndicator) &&
  isModuleExportsAccessExpression(node);

export const bindModuleExportsAccess = dual3(
  (binding: FileBinding, node: Node, scope: Scope): Declared => {
    if (
      !isAccessExpression(node) ||
      !isTrackedModuleExportsAccess(binding, node) ||
      shadowsModule(binding, scope)
    ) {
      return Option.none();
    }
    return Option.some(
      declare(binding, {
        target: { table: Option.some(binding.locals), parent: Option.none() },
        node: node.expression,
        flags: MODULE_LOCAL,
      }),
    );
  },
);
