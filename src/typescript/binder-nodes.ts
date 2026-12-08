import { Option, Predicate } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type { ExportDeclaration, Node } from "tsrs/ast";
import {
  isExportAssignment,
  isExportDeclaration,
  isImportClause,
  isModuleDeclaration,
  isNamespaceExport,
  isSourceFile,
} from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import {
  declareExport,
  declareSourceFileMember,
  ALIAS,
  inBlock,
  inContainer,
} from "./binder-declarations.ts";
import type { FileBinding, Scope, SymbolFlagPair } from "./binder-declarations.ts";
import { NON_INSTANTIATED, getModuleInstanceState, isConstEnum } from "./binder-module-state.ts";
import { isAmbientModule } from "./binder-names.ts";
import { isAliasableExpression } from "./binder-syntax.ts";
import { EMPTY } from "./flags.ts";

/** Declares the symbol a declaration node introduces in its file and scope. */
export type NodeBinder = (binding: FileBinding, node: Node, scope: Scope) => void;

/** Pairs the symbol flags a declaration adds with the flags it may not merge with. */
const flagPair = (includes: number, excludes: number): SymbolFlagPair => ({ includes, excludes });

/**
 * Symbol flags of a function declaration.
 * @hime5 vite-plus-adopt.binder-nodes.function
 */
const FUNCTION = flagPair(SymbolFlags.Function, SymbolFlags.FunctionExcludes);

/**
 * Symbol flags of a namespace or ambient module that has a runtime value.
 * @hime5 vite-plus-adopt.binder-nodes.value-module
 */
const VALUE_MODULE = flagPair(SymbolFlags.ValueModule, SymbolFlags.ValueModuleExcludes);

/**
 * Symbol flags of a namespace that holds only types and emits nothing.
 * @hime5 vite-plus-adopt.binder-nodes.namespace-module
 */
const NAMESPACE_MODULE = flagPair(SymbolFlags.NamespaceModule, SymbolFlags.NamespaceModuleExcludes);

/**
 * Symbol flags of a const enum, which is inlined at use sites.
 * @hime5 vite-plus-adopt.binder-nodes.const-enum
 */
const CONST_ENUM = flagPair(SymbolFlags.ConstEnum, SymbolFlags.ConstEnumExcludes);

/**
 * Symbol flags of an enum that exists at runtime.
 * @hime5 vite-plus-adopt.binder-nodes.regular-enum
 */
const REGULAR_ENUM = flagPair(SymbolFlags.RegularEnum, SymbolFlags.RegularEnumExcludes);

/**
 * Symbol flags of an export-all declaration, which conflicts with nothing.
 * @hime5 vite-plus-adopt.binder-nodes.export-star
 */
const EXPORT_STAR = flagPair(SymbolFlags.ExportStar, EMPTY);

/**
 * Symbol flags of an export assignment that refers to another entity, so it re-exports that entity.
 * @hime5 vite-plus-adopt.binder-nodes.export-alias
 */
const EXPORT_ALIAS = flagPair(SymbolFlags.Alias, SymbolFlags.All);

/**
 * Symbol flags of an export assignment of an arbitrary expression, which exports a value.
 * @hime5 vite-plus-adopt.binder-nodes.export-property
 */
const EXPORT_PROPERTY = flagPair(SymbolFlags.Property, SymbolFlags.All);

/** Declares a function in its block in strict code and in its function container otherwise. */
const bindFunction: NodeBinder = (binding, node, scope) => {
  if (binding.strict) {
    inBlock(FUNCTION)(binding, node, scope);
    return;
  }
  inContainer(FUNCTION)(binding, node, scope);
};

/** Declares an enum in its block with const or regular enum flags. */
const bindEnum: NodeBinder = (binding, node, scope) => {
  if (isConstEnum(node)) {
    inBlock(CONST_ENUM)(binding, node, scope);
    return;
  }
  inBlock(REGULAR_ENUM)(binding, node, scope);
};

/**
 * Tells whether a top-level module declaration sits in a file that is itself a module, which makes
 * it an augmentation.
 */
const isModuleAugmentationExternal = (binding: FileBinding, node: Node): boolean =>
  isSourceFile(node.parent) && binding.isExternalModule;

/**
 * Chooses whether a module declaration binds as a value module or a type-only namespace from its
 * instance state.
 */
const moduleFlags = (binding: FileBinding, node: Node): SymbolFlagPair => {
  if (isAmbientModule(node) && !isModuleAugmentationExternal(binding, node)) {
    return VALUE_MODULE;
  }
  if (getModuleInstanceState(node) === NON_INSTANTIATED) {
    return NAMESPACE_MODULE;
  }
  return VALUE_MODULE;
};

/** Declares a module declaration at the top level of a file as a member of that file. */
const bindModuleDeclaration: NodeBinder = (binding, node, scope) => {
  if (scope.containerIsFile && isModuleDeclaration(node)) {
    declareSourceFileMember(binding, node, moduleFlags(binding, node));
  }
};

/** Declares the default import name of an import clause as an alias. */
const bindImportClause: NodeBinder = (binding, node, scope) => {
  if (isImportClause(node) && Predicate.isNotUndefined(node.name)) {
    inContainer(ALIAS)(binding, node, scope);
  }
};

/** Tells whether exports can be declared here: at file level in a file with its own symbol. */
const hasFileExports = (binding: FileBinding, scope: Scope): boolean =>
  scope.containerIsFile && Option.isSome(Option.fromNullishOr(binding.symbol));

/** Declares an export-all or a namespace re-export of an export declaration. */
const bindExportClause = (binding: FileBinding, node: ExportDeclaration): void => {
  const clause = node.exportClause;
  if (Predicate.isUndefined(clause)) {
    declareExport(binding, node, EXPORT_STAR);
    return;
  }
  if (isNamespaceExport(clause)) {
    declareExport(binding, clause, ALIAS);
  }
};

/** Declares the exports a top-level export declaration introduces. */
const bindExportDeclaration: NodeBinder = (binding, node, scope) => {
  if (hasFileExports(binding, scope) && isExportDeclaration(node)) {
    bindExportClause(binding, node);
  }
};

/**
 * Declares the symbol of export default or export equals, as an alias or a property depending on
 * the expression.
 */
const bindExportAssignment: NodeBinder = (binding, node, scope) => {
  if (!hasFileExports(binding, scope) || !isExportAssignment(node)) {
    return;
  }
  const flags = Option.getOrElse(
    Option.liftPredicate(EXPORT_ALIAS, () => isAliasableExpression(node.expression)),
    () => EXPORT_PROPERTY,
  );
  const symbol = declareExport(binding, node, flags);
  if (node.isExportEquals) {
    symbol.setValueDeclaration(node);
  }
};

/**
 * Which binder declares the symbol of each kind of declaration node.
 * @hime5 vite-plus-adopt.binder-nodes.declaration-binders
 */
export const DECLARATION_BINDERS: ReadonlyMap<SyntaxKind, NodeBinder> = new Map([
  [SyntaxKind.FunctionDeclaration, bindFunction],
  [SyntaxKind.ClassDeclaration, inBlock(flagPair(SymbolFlags.Class, SymbolFlags.ClassExcludes))],
  [
    SyntaxKind.InterfaceDeclaration,
    inBlock(flagPair(SymbolFlags.Interface, SymbolFlags.InterfaceExcludes)),
  ],
  [
    SyntaxKind.TypeAliasDeclaration,
    inBlock(flagPair(SymbolFlags.TypeAlias, SymbolFlags.TypeAliasExcludes)),
  ],
  [SyntaxKind.EnumDeclaration, bindEnum],
  [SyntaxKind.ModuleDeclaration, bindModuleDeclaration],
  [SyntaxKind.ImportEqualsDeclaration, inContainer(ALIAS)],
  [SyntaxKind.NamespaceImport, inContainer(ALIAS)],
  [SyntaxKind.ImportSpecifier, inContainer(ALIAS)],
  [SyntaxKind.ExportSpecifier, inContainer(ALIAS)],
  [SyntaxKind.ImportClause, bindImportClause],
  [SyntaxKind.ExportDeclaration, bindExportDeclaration],
  [SyntaxKind.ExportAssignment, bindExportAssignment],
]);
