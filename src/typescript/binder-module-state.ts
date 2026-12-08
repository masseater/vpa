import { Array as Arr, Option, Predicate, pipe } from "effect";
import { ModifierFlags } from "tsrs/ast";
import type { ExportDeclaration, ExportSpecifier, NamedExports, Node } from "tsrs/ast";
import {
  isEnumDeclaration,
  isExportDeclaration,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isInterfaceDeclaration,
  isModuleBlock,
  isModuleDeclaration,
  isNamedExports,
  isTypeAliasDeclaration,
} from "tsrs/ast/is";

import { hasSyntacticModifier, isNodeValue } from "./binder-names.ts";
import { nameText } from "./binder-syntax.ts";

/**
 * Module state of a namespace that holds only types and emits no runtime value.
 * @hime5 vite-plus-adopt.binder-module-state.non-instantiated
 */
export const NON_INSTANTIATED = 0;

/**
 * Module state of a namespace that emits a runtime value.
 * @hime5 vite-plus-adopt.binder-module-state.instantiated
 */
const INSTANTIATED = 1;

/**
 * Module state of a namespace whose only values are const enums, inlined at use sites.
 * @hime5 vite-plus-adopt.binder-module-state.const-enum-only
 */
const CONST_ENUM_ONLY = 2;

/** Whether a namespace produces a runtime object, as the TypeScript binder classifies it. */
export type ModuleInstanceState =
  | typeof NON_INSTANTIATED
  | typeof INSTANTIATED
  | typeof CONST_ENUM_ONLY;

/** Classifier that tells the module state of a syntax node. */
export type StateOf = (node: Node) => ModuleInstanceState;

/** Tells whether a declaration carries the const modifier. */
export const isConstEnum = (node: Node): boolean => hasSyntacticModifier(node, ModifierFlags.Const);

/** Combines states so the strongest one wins and an instantiated state stays. */
const keepFirstInstantiated = (
  state: ModuleInstanceState,
  next: ModuleInstanceState,
): ModuleInstanceState => {
  if (state === INSTANTIATED || next <= state) {
    return state;
  }
  return next;
};

/** Combines the states of block statements, skipping those that emit nothing. */
const keepBlockState = (
  state: ModuleInstanceState,
  next: ModuleInstanceState,
): ModuleInstanceState => {
  if (state === INSTANTIATED || next === NON_INSTANTIATED) {
    return state;
  }
  return next;
};

/** Tells whether a statement declares the given identifier. */
const declaresName = (statement: Node, name: string): boolean =>
  "name" in statement &&
  isNodeValue(statement.name) &&
  Option.contains(nameText(statement.name), name);

/** Statements of a module block, or none for any other node. */
const statementsOf = (node: Node): readonly Node[] => {
  if (isModuleBlock(node)) {
    return node.statements;
  }
  return [];
};

/** State of the local declarations an export specifier refers to. */
const aliasTargetState = (specifier: ExportSpecifier, stateOf: StateOf): ModuleInstanceState => {
  const name = Option.getOrElse(nameText(specifier.propertyName ?? specifier.name), () => "");
  const matching = pipe(
    statementsOf(specifier.parent.parent.parent),
    Arr.filter((statement) => declaresName(statement, name)),
  );
  if (!Arr.isReadonlyArrayNonEmpty(matching)) {
    return INSTANTIATED;
  }
  return Arr.reduce(matching, NON_INSTANTIATED, (state: ModuleInstanceState, statement) =>
    keepFirstInstantiated(state, stateOf(statement)),
  );
};

/**
 * Named exports of an export declaration that re-exports local names rather than another module.
 */
const localNamedExports = (node: ExportDeclaration): Option.Option<NamedExports> =>
  Option.fromNullishOr(node.exportClause).pipe(
    Option.flatMap((clause) => Option.liftPredicate(clause, isNamedExports)),
    Option.filter(() => Predicate.isUndefined(node.moduleSpecifier)),
  );

/** State an export declaration contributes to its namespace. */
const exportDeclarationState = (node: ExportDeclaration, stateOf: StateOf): ModuleInstanceState => {
  if (node.isTypeOnly) {
    return NON_INSTANTIATED;
  }
  return Option.match(localNamedExports(node), {
    onNone: () => INSTANTIATED,
    onSome: (clause) =>
      Arr.reduce(clause.elements, NON_INSTANTIATED, (state: ModuleInstanceState, specifier) =>
        keepFirstInstantiated(state, aliasTargetState(specifier, stateOf)),
      ),
  });
};

/** Tells whether a node is an interface or a type alias. */
const isTypeDeclaration = (node: Node): boolean =>
  isInterfaceDeclaration(node) || isTypeAliasDeclaration(node);

/** Tells whether a node declares a const enum. */
const isConstEnumDeclaration = (node: Node): boolean =>
  isEnumDeclaration(node) && isConstEnum(node);

/** Tells whether a node is an import that the namespace does not re-export. */
const isUnexportedImport = (node: Node): boolean =>
  (isImportDeclaration(node) || isImportEqualsDeclaration(node)) &&
  !hasSyntacticModifier(node, ModifierFlags.Export);

/**
 * Declaration kinds whose state is known without looking inside them.
 * @hime5 vite-plus-adopt.binder-module-state.declaration-states
 */
const DECLARATION_STATES: readonly (readonly [
  matches: (node: Node) => boolean,
  state: ModuleInstanceState,
])[] = [
  [isTypeDeclaration, NON_INSTANTIATED],
  [isConstEnumDeclaration, CONST_ENUM_ONLY],
  [isUnexportedImport, NON_INSTANTIATED],
];

/** State fixed by the kind of a declaration, when it has one. */
const declarationState = (node: Node): Option.Option<ModuleInstanceState> =>
  Arr.findFirst(DECLARATION_STATES, ([matches]) => matches(node)).pipe(
    Option.map(([, state]) => state),
  );

/** State of an export, block or namespace, found from what it contains. */
const containerState = (node: Node, stateOf: StateOf): ModuleInstanceState => {
  if (isExportDeclaration(node)) {
    return exportDeclarationState(node, stateOf);
  }
  if (isModuleBlock(node)) {
    return Arr.reduce(node.statements, NON_INSTANTIATED, (state: ModuleInstanceState, statement) =>
      keepBlockState(state, stateOf(statement)),
    );
  }
  if (isModuleDeclaration(node)) {
    return Option.match(Option.fromNullishOr(node.body), {
      onNone: () => INSTANTIATED,
      onSome: stateOf,
    });
  }
  return INSTANTIATED;
};

/** Classifies a node the way the TypeScript binder decides whether a namespace emits code. */
export const getModuleInstanceState: StateOf = (node) =>
  Option.getOrElse(declarationState(node), () => containerState(node, getModuleInstanceState));
