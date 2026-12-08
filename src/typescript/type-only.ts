import { Array as Arr, Option, Predicate, pipe } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type { ExportDeclaration, Node } from "tsrs/ast";
import {
  isExportDeclaration,
  isExportSpecifier,
  isImportClause,
  isImportEqualsDeclaration,
  isImportSpecifier,
  isNamespaceExport,
  isNamespaceImport,
} from "tsrs/ast/is";

const isTypeOnlyImportClause = (node: Node): boolean =>
  isImportClause(node) && node.phaseModifier === SyntaxKind.TypeKeyword;

type TypeOnlyRule = (node: Node) => Option.Option<boolean>;

const rule =
  <Narrowed extends Node>(
    guard: (node: Node) => node is Narrowed,
    test: (node: Narrowed) => boolean,
  ): TypeOnlyRule =>
  (node) =>
    Option.liftPredicate(node, guard).pipe(Option.map(test));

const isTypeOnlyExportStatement = (node: Node): boolean =>
  isExportDeclaration(node) && node.isTypeOnly;

const isTypeOnlyReexportAll = (node: ExportDeclaration): boolean =>
  pipe(
    [
      node.isTypeOnly,
      Predicate.isNotUndefined(node.moduleSpecifier),
      Predicate.isUndefined(node.exportClause),
    ],
    Arr.every(Boolean),
  );

/** @hime5 vite-plus-adopt.type-only.rules Checks for each kind of import or export node, telling whether it is erased as type-only. */
const TYPE_ONLY_RULES: readonly TypeOnlyRule[] = [
  rule(
    isImportSpecifier,
    (specifier) => specifier.isTypeOnly || isTypeOnlyImportClause(specifier.parent.parent),
  ),
  rule(isNamespaceImport, (namespace) => isTypeOnlyImportClause(namespace.parent)),
  rule(isImportEqualsDeclaration, (declaration) => declaration.isTypeOnly),
  rule(isImportClause, isTypeOnlyImportClause),
  rule(
    isExportSpecifier,
    (specifier) => specifier.isTypeOnly || isTypeOnlyExportStatement(specifier.parent.parent),
  ),
  rule(isExportDeclaration, isTypeOnlyReexportAll),
  rule(isNamespaceExport, (namespace) => isTypeOnlyExportStatement(namespace.parent)),
];

export const isTypeOnlyImportOrExportDeclaration = (node: Node): boolean =>
  Arr.findFirst(TYPE_ONLY_RULES, (check) => check(node)).pipe(Option.getOrElse(() => false));
