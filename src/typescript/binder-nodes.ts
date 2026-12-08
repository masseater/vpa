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

export type NodeBinder = (binding: FileBinding, node: Node, scope: Scope) => void;

const flagPair = (includes: number, excludes: number): SymbolFlagPair => ({ includes, excludes });

/** @hime5 vite-plus-adopt.binder-nodes.function Symbol flags of a function declaration. */
const FUNCTION = flagPair(SymbolFlags.Function, SymbolFlags.FunctionExcludes);

/** @hime5 vite-plus-adopt.binder-nodes.value-module Symbol flags of a namespace or ambient module that has a runtime value. */
const VALUE_MODULE = flagPair(SymbolFlags.ValueModule, SymbolFlags.ValueModuleExcludes);

/** @hime5 vite-plus-adopt.binder-nodes.namespace-module Symbol flags of a namespace that holds only types and emits nothing. */
const NAMESPACE_MODULE = flagPair(SymbolFlags.NamespaceModule, SymbolFlags.NamespaceModuleExcludes);

/** @hime5 vite-plus-adopt.binder-nodes.const-enum Symbol flags of a const enum, which is inlined at use sites. */
const CONST_ENUM = flagPair(SymbolFlags.ConstEnum, SymbolFlags.ConstEnumExcludes);

/** @hime5 vite-plus-adopt.binder-nodes.regular-enum Symbol flags of an enum that exists at runtime. */
const REGULAR_ENUM = flagPair(SymbolFlags.RegularEnum, SymbolFlags.RegularEnumExcludes);

/** @hime5 vite-plus-adopt.binder-nodes.export-star Symbol flags of an export-all declaration, which conflicts with nothing. */
const EXPORT_STAR = flagPair(SymbolFlags.ExportStar, EMPTY);

/** @hime5 vite-plus-adopt.binder-nodes.export-alias Symbol flags of an export assignment that refers to another entity, so it re-exports that entity. */
const EXPORT_ALIAS = flagPair(SymbolFlags.Alias, SymbolFlags.All);

/** @hime5 vite-plus-adopt.binder-nodes.export-property Symbol flags of an export assignment of an arbitrary expression, which exports a value. */
const EXPORT_PROPERTY = flagPair(SymbolFlags.Property, SymbolFlags.All);

const bindFunction: NodeBinder = (binding, node, scope) => {
  if (binding.strict) {
    inBlock(FUNCTION)(binding, node, scope);
    return;
  }
  inContainer(FUNCTION)(binding, node, scope);
};

const bindEnum: NodeBinder = (binding, node, scope) => {
  if (isConstEnum(node)) {
    inBlock(CONST_ENUM)(binding, node, scope);
    return;
  }
  inBlock(REGULAR_ENUM)(binding, node, scope);
};

const isModuleAugmentationExternal = (binding: FileBinding, node: Node): boolean =>
  isSourceFile(node.parent) && binding.isExternalModule;

const moduleFlags = (binding: FileBinding, node: Node): SymbolFlagPair => {
  if (isAmbientModule(node) && !isModuleAugmentationExternal(binding, node)) {
    return VALUE_MODULE;
  }
  if (getModuleInstanceState(node) === NON_INSTANTIATED) {
    return NAMESPACE_MODULE;
  }
  return VALUE_MODULE;
};

const bindModuleDeclaration: NodeBinder = (binding, node, scope) => {
  if (scope.containerIsFile && isModuleDeclaration(node)) {
    declareSourceFileMember(binding, node, moduleFlags(binding, node));
  }
};

const bindImportClause: NodeBinder = (binding, node, scope) => {
  if (isImportClause(node) && Predicate.isNotUndefined(node.name)) {
    inContainer(ALIAS)(binding, node, scope);
  }
};

const hasFileExports = (binding: FileBinding, scope: Scope): boolean =>
  scope.containerIsFile && Option.isSome(Option.fromNullishOr(binding.symbol));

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

const bindExportDeclaration: NodeBinder = (binding, node, scope) => {
  if (hasFileExports(binding, scope) && isExportDeclaration(node)) {
    bindExportClause(binding, node);
  }
};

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

/** @hime5 vite-plus-adopt.binder-nodes.declaration-binders Which binder declares the symbol of each kind of declaration node. */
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
