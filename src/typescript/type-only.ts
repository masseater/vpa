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

/** Tells whether a node is an import clause written with the type keyword. */
const isTypeOnlyImportClause = (node: Node): boolean =>
  isImportClause(node) && node.phaseModifier === SyntaxKind.TypeKeyword;

/**
 * A check that applies to one kind of import or export node and says whether it is type-only, or
 * does not apply.
 */
type TypeOnlyRule = (node: Node) => Option.Option<boolean>;

/** Builds a check that applies to the nodes a guard accepts and tests them for being type-only. */
const rule =
  <Narrowed extends Node>(
    guard: (node: Node) => node is Narrowed,
    test: (node: Narrowed) => boolean,
  ): TypeOnlyRule =>
  (node) =>
    Option.liftPredicate(node, guard).pipe(Option.map(test));

/** Tells whether a node is an export declaration written with the type keyword. */
const isTypeOnlyExportStatement = (node: Node): boolean =>
  isExportDeclaration(node) && node.isTypeOnly;

/** Tells whether an export declaration re-exports everything from a module as types only. */
const isTypeOnlyReexportAll = (node: ExportDeclaration): boolean =>
  pipe(
    [
      node.isTypeOnly,
      Predicate.isNotUndefined(node.moduleSpecifier),
      Predicate.isUndefined(node.exportClause),
    ],
    Arr.every(Boolean),
  );

/**
 * Checks for each kind of import or export node, telling whether it is erased as type-only.
 * @hime5 vite-plus-adopt.type-only.rules
 */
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

/**
 * Tells whether an import or export node only brings in or passes on types, matching TypeScript's
 * own check.
 */
export const isTypeOnlyImportOrExportDeclaration = (node: Node): boolean =>
  Arr.findFirst(TYPE_ONLY_RULES, (check) => check(node)).pipe(Option.getOrElse(() => false));
