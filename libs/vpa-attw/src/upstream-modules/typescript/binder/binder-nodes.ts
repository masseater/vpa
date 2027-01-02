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

import { NO_FLAGS } from "#/upstream-modules/typescript/flags.ts";

import {
  ALIAS,
  declareExport,
  declareSourceFileMember,
  inBlock,
  inContainer,
} from "./binder-declarations.ts";
import type {
  Declared,
  FileBinding,
  NodeBinder,
  Scope,
  SymbolFlagPair,
} from "./binder-declarations.ts";
import { NON_INSTANTIATED, getModuleInstanceState, isConstEnum } from "./binder-module-state.ts";
import { isAmbientModule } from "./binder-names.ts";
import { isAliasableExpression } from "./binder-syntax.ts";

const flagPair = (includes: number, excludes: number): SymbolFlagPair => ({ includes, excludes });

/** @hime5 vpa-attw.binder-nodes.function */
const FUNCTION = flagPair(SymbolFlags.Function, SymbolFlags.FunctionExcludes);

/** @hime5 vpa-attw.binder-nodes.value-module */
const VALUE_MODULE = flagPair(SymbolFlags.ValueModule, SymbolFlags.ValueModuleExcludes);

/** @hime5 vpa-attw.binder-nodes.namespace-module */
const NAMESPACE_MODULE = flagPair(SymbolFlags.NamespaceModule, SymbolFlags.NamespaceModuleExcludes);

/** @hime5 vpa-attw.binder-nodes.const-enum */
const CONST_ENUM = flagPair(SymbolFlags.ConstEnum, SymbolFlags.ConstEnumExcludes);

/** @hime5 vpa-attw.binder-nodes.regular-enum */
const REGULAR_ENUM = flagPair(SymbolFlags.RegularEnum, SymbolFlags.RegularEnumExcludes);

/** @hime5 vpa-attw.binder-nodes.export-star */
const EXPORT_STAR = flagPair(SymbolFlags.ExportStar, NO_FLAGS);

/** @hime5 vpa-attw.binder-nodes.export-alias */
const EXPORT_ALIAS = flagPair(SymbolFlags.Alias, SymbolFlags.All);

/** @hime5 vpa-attw.binder-nodes.export-property */
const EXPORT_PROPERTY = flagPair(SymbolFlags.Property, SymbolFlags.All);

const bindFunction: NodeBinder<Node> = (binding, node, scope) => {
  if (binding.strict) {
    return inBlock(FUNCTION)(binding, node, scope);
  }
  return inContainer(FUNCTION)(binding, node, scope);
};

const bindEnum: NodeBinder<Node> = (binding, node, scope) => {
  if (isConstEnum(node)) {
    return inBlock(CONST_ENUM)(binding, node, scope);
  }
  return inBlock(REGULAR_ENUM)(binding, node, scope);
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

const bindModuleDeclaration: NodeBinder<Node> = (binding, node, scope) => {
  if (scope.containerIsFile && isModuleDeclaration(node)) {
    return Option.some(declareSourceFileMember(binding, node, moduleFlags(binding, node)));
  }
  return Option.none();
};

const bindImportClause: NodeBinder<Node> = (binding, node, scope) => {
  if (isImportClause(node) && Predicate.isNotUndefined(node.name)) {
    return inContainer(ALIAS)(binding, node, scope);
  }
  return Option.none();
};

const hasFileExports = (binding: FileBinding, scope: Scope): boolean =>
  scope.containerIsFile && Option.isSome(Option.fromNullishOr(binding.symbol));

const bindExportClause = (binding: FileBinding, node: ExportDeclaration): Declared => {
  const clause = node.exportClause;
  if (Predicate.isUndefined(clause)) {
    return Option.some(declareExport(binding, node, EXPORT_STAR));
  }
  if (isNamespaceExport(clause)) {
    return Option.some(declareExport(binding, clause, ALIAS));
  }
  return Option.none();
};

const bindExportDeclaration: NodeBinder<Node> = (binding, node, scope) => {
  if (hasFileExports(binding, scope) && isExportDeclaration(node)) {
    return bindExportClause(binding, node);
  }
  return Option.none();
};

const bindExportAssignment: NodeBinder<Node> = (binding, node, scope) => {
  if (!hasFileExports(binding, scope) || !isExportAssignment(node)) {
    return Option.none();
  }
  const flags = Option.getOrElse(
    Option.liftPredicate(EXPORT_ALIAS, () => isAliasableExpression(node.expression)),
    () => EXPORT_PROPERTY,
  );
  const symbol = declareExport(binding, node, flags);
  if (node.isExportEquals) {
    symbol.setValueDeclaration(node);
  }
  return Option.some(symbol);
};

/** @hime5 vpa-attw.binder-nodes.declaration-binders */
export const DECLARATION_BINDERS: ReadonlyMap<SyntaxKind, NodeBinder<Node>> = new Map([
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
