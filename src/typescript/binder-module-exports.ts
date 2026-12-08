import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { BinaryExpression, Node } from "tsrs/ast";
import { isObjectLiteralExpression, isShorthandPropertyAssignment } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { dual3 } from "#/dual.ts";

import {
  isExportsOrModuleExportsOrAlias,
  lookupSymbolForName,
  setCommonJsModuleIndicator,
} from "./binder-cjs.ts";
import { declare, declareExport } from "./binder-declarations.ts";
import type { FileBinding, Scope, SymbolFlagPair } from "./binder-declarations.ts";
import {
  getRightMostAssignedExpression,
  isAccessExpression,
  isAliasableExpression,
  isModuleExportsAccessExpression,
} from "./binder-syntax.ts";
import { EMPTY, combineFlags } from "./flags.ts";

/** Tells whether a node is an object literal without properties. */
const isEmptyObjectLiteral = (node: Node): boolean =>
  isObjectLiteralExpression(node) && !Arr.isReadonlyArrayNonEmpty(node.properties);

/**
 * Flags declared for `module.exports` when it is assigned something aliasable, such as an
 * identifier or shorthand properties.
 * @hime5 vite-plus-adopt.binder-module-exports.alias-flags
 */
const MODULE_EXPORTS_ALIAS: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.Alias, SymbolFlags.Assignment),
  excludes: EMPTY,
};

/**
 * Flags declared for `module.exports` when it is assigned a plain value that becomes the module's
 * export.
 * @hime5 vite-plus-adopt.binder-module-exports.value-flags
 */
const MODULE_EXPORTS_VALUE: SymbolFlagPair = {
  includes: combineFlags(
    SymbolFlags.Property,
    SymbolFlags.ExportValue,
    SymbolFlags.ValueModule,
    SymbolFlags.Assignment,
  ),
  excludes: EMPTY,
};

/**
 * Declares each shorthand property of an object assigned to `module.exports` as an exported alias,
 * and tells whether it did.
 */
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

/**
 * Tells whether an assigned value declares nothing, as an empty object or a re-assignment of
 * exports at file level.
 */
const isUnboundModuleExportsValue = (binding: FileBinding, assigned: Node, scope: Scope): boolean =>
  isEmptyObjectLiteral(assigned) ||
  (scope.containerIsFile && isExportsOrModuleExportsOrAlias(binding, assigned));

/**
 * Binds an assignment to `module.exports` in a CommonJS file as the module's export, as the
 * TypeScript binder does.
 */
export const bindModuleExportsAssignment = dual3(
  (binding: FileBinding, node: BinaryExpression, scope: Scope): void => {
    const assigned = getRightMostAssignedExpression(node.right);
    if (
      !setCommonJsModuleIndicator(binding, node) ||
      isUnboundModuleExportsValue(binding, assigned, scope) ||
      bindShorthandExports(binding, assigned)
    ) {
      return;
    }
    const flags = Option.getOrElse(
      Option.liftPredicate(MODULE_EXPORTS_ALIAS, () => isAliasableExpression(node.right)),
      () => MODULE_EXPORTS_VALUE,
    );
    declareExport(binding, node, flags).setValueDeclaration(node);
  },
);

/**
 * Flags of the local `module` variable declared when a JavaScript file reads `module.exports`.
 * @hime5 vite-plus-adopt.binder-module-exports.module-local-flags
 */
const MODULE_LOCAL: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.FunctionScopedVariable, SymbolFlags.ModuleExports),
  excludes: SymbolFlags.FunctionScopedVariableExcludes,
};

/** Tells whether a file-level `module` binding already exists, so no implicit one is declared. */
const shadowsModule = (binding: FileBinding, scope: Scope): boolean =>
  scope.blockIsFile && Option.isSome(lookupSymbolForName(binding, "module"));

/** Tells whether a node reads `module.exports` in a JavaScript file already marked as CommonJS. */
const isTrackedModuleExportsAccess = (binding: FileBinding, node: Node): boolean =>
  binding.isJs &&
  Predicate.isNotUndefined(binding.commonJsModuleIndicator) &&
  isModuleExportsAccessExpression(node);

/**
 * Declares the implicit `module` local when a CommonJS JavaScript file accesses `module.exports`.
 */
export const bindModuleExportsAccess = dual3(
  (binding: FileBinding, node: Node, scope: Scope): void => {
    if (
      !isAccessExpression(node) ||
      !isTrackedModuleExportsAccess(binding, node) ||
      shadowsModule(binding, scope)
    ) {
      return;
    }
    declare(binding, {
      target: { table: Option.some(binding.locals), parent: Option.none() },
      node: node.expression,
      flags: MODULE_LOCAL,
    });
  },
);
