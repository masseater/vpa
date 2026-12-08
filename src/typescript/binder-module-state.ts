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

/** @hime5 vite-plus-adopt.binder-module-state.non-instantiated Module state of a namespace that holds only types and emits no runtime value. */
export const NON_INSTANTIATED = 0;

/** @hime5 vite-plus-adopt.binder-module-state.instantiated Module state of a namespace that emits a runtime value. */
const INSTANTIATED = 1;

/** @hime5 vite-plus-adopt.binder-module-state.const-enum-only Module state of a namespace whose only values are const enums, inlined at use sites. */
const CONST_ENUM_ONLY = 2;

export type ModuleInstanceState =
  | typeof NON_INSTANTIATED
  | typeof INSTANTIATED
  | typeof CONST_ENUM_ONLY;

export type StateOf = (node: Node) => ModuleInstanceState;

export const isConstEnum = (node: Node): boolean => hasSyntacticModifier(node, ModifierFlags.Const);

const keepFirstInstantiated = (
  state: ModuleInstanceState,
  next: ModuleInstanceState,
): ModuleInstanceState => {
  if (state === INSTANTIATED || next <= state) {
    return state;
  }
  return next;
};

const keepBlockState = (
  state: ModuleInstanceState,
  next: ModuleInstanceState,
): ModuleInstanceState => {
  if (state === INSTANTIATED || next === NON_INSTANTIATED) {
    return state;
  }
  return next;
};

const declaresName = (statement: Node, name: string): boolean =>
  "name" in statement &&
  isNodeValue(statement.name) &&
  Option.contains(nameText(statement.name), name);

const statementsOf = (node: Node): readonly Node[] => {
  if (isModuleBlock(node)) {
    return node.statements;
  }
  return [];
};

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

const localNamedExports = (node: ExportDeclaration): Option.Option<NamedExports> =>
  Option.fromNullishOr(node.exportClause).pipe(
    Option.flatMap((clause) => Option.liftPredicate(clause, isNamedExports)),
    Option.filter(() => Predicate.isUndefined(node.moduleSpecifier)),
  );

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

const isTypeDeclaration = (node: Node): boolean =>
  isInterfaceDeclaration(node) || isTypeAliasDeclaration(node);

const isConstEnumDeclaration = (node: Node): boolean =>
  isEnumDeclaration(node) && isConstEnum(node);

const isUnexportedImport = (node: Node): boolean =>
  (isImportDeclaration(node) || isImportEqualsDeclaration(node)) &&
  !hasSyntacticModifier(node, ModifierFlags.Export);

/** @hime5 vite-plus-adopt.binder-module-state.declaration-states Declaration kinds whose state is known without looking inside them. */
const DECLARATION_STATES: readonly (readonly [
  matches: (node: Node) => boolean,
  state: ModuleInstanceState,
])[] = [
  [isTypeDeclaration, NON_INSTANTIATED],
  [isConstEnumDeclaration, CONST_ENUM_ONLY],
  [isUnexportedImport, NON_INSTANTIATED],
];

const declarationState = (node: Node): Option.Option<ModuleInstanceState> =>
  Arr.findFirst(DECLARATION_STATES, ([matches]) => matches(node)).pipe(
    Option.map(([, state]) => state),
  );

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

export const getModuleInstanceState: StateOf = (node) =>
  Option.getOrElse(declarationState(node), () => containerState(node, getModuleInstanceState));
