import { withoutExtension } from "@r_masseater/quinvaro";
import { Option, Predicate, pipe } from "effect";
import type { BinaryExpression, CallExpression, Node } from "tsrs/ast";
import { isIdentifier, isPropertyAccessExpression, isVariableDeclaration } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { dual2, dual3 } from "#/upstream-modules/typescript/dual.ts";
import { NO_FLAGS, combineFlags } from "#/upstream-modules/typescript/flags.ts";

import { declare, exportsOf } from "./binder-declarations.ts";
import type { Declared, FileBinding, Scope, SymbolFlagPair } from "./binder-declarations.ts";
import { BoundSymbol, escapeLeadingUnderscores, exportOf } from "./binder-symbols.ts";
import {
  getElementOrPropertyAccessName,
  isAccessExpression,
  isAliasableExpression,
  isAssignmentExpression,
  isExportsIdentifier,
  isModuleExportsAccessExpression,
} from "./binder-syntax.ts";
import type { AccessExpression } from "./binder-syntax.ts";

/** @hime5 vpa-attw.binder-cjs.entity-name-walk */
export interface EntityNameWalk {
  readonly node: Node;
  readonly containerIsFile: boolean;
  readonly action: (
    name: Node,
    symbol: Option.Option<BoundSymbol>,
    parent: Option.Option<BoundSymbol>,
  ) => Option.Option<BoundSymbol>;
}

/** @hime5 vpa-attw.binder-cjs.max-alias-steps */
const MAX_ALIAS_STEPS = 100;

/** @hime5 vpa-attw.binder-cjs.alias-step */
const ALIAS_STEP = 1;

/** @hime5 vpa-attw.binder-cjs.module-assignment-flags */
const MODULE_ASSIGNMENT = combineFlags(SymbolFlags.Module, SymbolFlags.Assignment);

/** @hime5 vpa-attw.binder-cjs.export-property-flags */
const EXPORT_PROPERTY: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.Property, SymbolFlags.ExportValue),
  excludes: NO_FLAGS,
};

/** @hime5 vpa-attw.binder-cjs.export-alias-flags */
const EXPORT_ALIAS: SymbolFlagPair = { includes: SymbolFlags.Alias, excludes: NO_FLAGS };

export const createFileSymbol = (binding: FileBinding): BoundSymbol => {
  const symbol = new BoundSymbol(NO_FLAGS, `"${withoutExtension(binding.file.fileName)}"`);
  symbol.addDeclaration(binding.file, SymbolFlags.ValueModule);
  binding.attach(symbol);
  return symbol;
};

export const lookupSymbolForName = dual2(
  (binding: FileBinding, name: string): Option.Option<BoundSymbol> => {
    const local = Option.fromNullishOr(binding.locals.entries.get(name)).pipe(
      Option.map((found: BoundSymbol) => found.exportSymbol ?? found),
    );
    return local.pipe(
      Option.orElse(() =>
        Option.fromNullishOr(binding.symbol).pipe(Option.flatMap((file) => exportOf(file, name))),
      ),
    );
  },
);

export const lookupIdentifier = dual2(
  (binding: FileBinding, node: Node): Option.Option<BoundSymbol> =>
    Option.flatMap(Option.liftPredicate(node, isIdentifier), (identifier) =>
      lookupSymbolForName(binding, escapeLeadingUnderscores(identifier.text)),
    ),
);

export const variableInitializer = dual2((binding: FileBinding, node: Node): Option.Option<Node> =>
  lookupIdentifier(binding, node).pipe(
    Option.flatMap((symbol) => Option.fromNullishOr(symbol.valueDeclaration)),
    Option.filter(isVariableDeclaration),
    Option.flatMap((declaration) => Option.fromNullishOr(declaration.initializer)),
  ),
);

const aliasSources = (binding: FileBinding, node: Node): readonly Node[] =>
  variableInitializer(binding, node).pipe(
    Option.map((initializer): readonly Node[] =>
      Option.match(Option.liftPredicate(initializer, isAssignmentExpression), {
        onNone: () => [initializer],
        onSome: (assignment) => [initializer, assignment.left, assignment.right],
      }),
    ),
    Option.getOrElse((): readonly Node[] => []),
  );

const isExportsReference = (node: Node): boolean =>
  isExportsIdentifier(node) || isModuleExportsAccessExpression(node);

const searchExportsAlias = (
  binding: FileBinding,
  queue: readonly Node[],
  steps: number,
): boolean => {
  const [next, ...rest] = queue;
  if (Predicate.isUndefined(next) || steps >= MAX_ALIAS_STEPS) {
    return false;
  }
  return (
    isExportsReference(next) ||
    searchExportsAlias(binding, [...rest, ...aliasSources(binding, next)], steps + ALIAS_STEP)
  );
};

export const isExportsOrModuleExportsOrAlias = dual2((binding: FileBinding, node: Node): boolean =>
  searchExportsAlias(binding, [node], NO_FLAGS),
);

export const setCommonJsModuleIndicator = dual2((binding: FileBinding, node: Node): boolean => {
  if (binding.isExternalModule) {
    return false;
  }
  if (Predicate.isUndefined(binding.commonJsModuleIndicator)) {
    binding.markCommonJs(node);
    createFileSymbol(binding);
  }
  return true;
});

const accessNameOrArgument = (node: AccessExpression): Node => {
  if (isPropertyAccessExpression(node)) {
    return node.name;
  }
  return node.argumentExpression;
};

const lookupInFileContainer = (
  binding: FileBinding,
  walk: EntityNameWalk,
): Option.Option<BoundSymbol> =>
  Option.liftPredicate(binding, () => walk.containerIsFile).pipe(
    Option.flatMap((bound) => lookupIdentifier(bound, walk.node)),
  );

export const memberOfAccess =
  (parent: Option.Option<BoundSymbol>) =>
  (node: AccessExpression): Option.Option<BoundSymbol> =>
    getElementOrPropertyAccessName(node).pipe(
      Option.flatMap((key) => parent.pipe(Option.flatMap((symbol) => exportOf(symbol, key)))),
    );

export const forEachIdentifierInEntityName = dual2(
  (binding: FileBinding, walk: EntityNameWalk): Option.Option<BoundSymbol> => {
    const { node } = walk;
    if (isExportsOrModuleExportsOrAlias(binding, node)) {
      return Option.fromNullishOr(binding.symbol);
    }
    if (isIdentifier(node)) {
      return walk.action(node, lookupInFileContainer(binding, walk), Option.none());
    }
    if (!isAccessExpression(node)) {
      return Option.none();
    }
    const parent = forEachIdentifierInEntityName(binding, { ...walk, node: node.expression });
    return walk.action(accessNameOrArgument(node), memberOfAccess(parent)(node), parent);
  },
);

const markModuleAssignment = (
  name: Node,
  symbol: Option.Option<BoundSymbol>,
): Option.Option<BoundSymbol> =>
  symbol.pipe(
    Option.map((found) => {
      found.addDeclaration(name, MODULE_ASSIGNMENT);
      return found;
    }),
  );

const exportsPropertyFlags = (node: BinaryExpression): SymbolFlagPair => {
  const target = node.left;
  const isAlias =
    isAliasableExpression(node.right) &&
    isAccessExpression(target) &&
    (isExportsIdentifier(target.expression) || isModuleExportsAccessExpression(target.expression));
  return Option.getOrElse(
    Option.liftPredicate(EXPORT_ALIAS, () => isAlias),
    () => EXPORT_PROPERTY,
  );
};

export const bindExportsPropertyAssignment = dual3(
  (binding: FileBinding, node: BinaryExpression, scope: Scope): Declared => {
    const { left } = node;
    if (!setCommonJsModuleIndicator(binding, node) || !isAccessExpression(left)) {
      return Option.none();
    }
    const owner = forEachIdentifierInEntityName(binding, {
      node: left.expression,
      containerIsFile: scope.containerIsFile,
      action: markModuleAssignment,
    });
    return pipe(
      owner,
      Option.map(() =>
        declare(binding, {
          target: exportsOf(owner),
          node: left,
          flags: exportsPropertyFlags(node),
        }),
      ),
    );
  },
);

export const bindObjectDefinePropertyExport = (
  binding: FileBinding,
  node: CallExpression,
  scope: Scope,
): Declared => {
  const [target] = node.arguments;
  if (!setCommonJsModuleIndicator(binding, node) || Predicate.isUndefined(target)) {
    return Option.none();
  }
  const owner = forEachIdentifierInEntityName(binding, {
    node: target,
    containerIsFile: scope.containerIsFile,
    action: markModuleAssignment,
  });
  return pipe(
    owner,
    Option.map(() => declare(binding, { target: exportsOf(owner), node, flags: EXPORT_PROPERTY })),
  );
};
