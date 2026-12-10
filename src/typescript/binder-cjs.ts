import { Option, Predicate, String as Str, Function as Fn } from "effect";
import type { BinaryExpression, CallExpression, Node } from "tsrs/ast";
import { isIdentifier, isPropertyAccessExpression, isVariableDeclaration } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { dual3 } from "#/dual.ts";

import { declare, exportsOf } from "./binder-declarations.ts";
import type { FileBinding, Scope, SymbolFlagPair } from "./binder-declarations.ts";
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
import { EMPTY, combineFlags } from "./flags.ts";

/** @hime5 vite-plus-adopt.binder-cjs.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.binder-cjs.entity-name-walk */
export interface EntityNameWalk {
  readonly node: Node;
  readonly containerIsFile: boolean;
  readonly action: (
    name: Node,
    symbol: Option.Option<BoundSymbol>,
    parent: Option.Option<BoundSymbol>,
  ) => Option.Option<BoundSymbol>;
}

/** @hime5 vite-plus-adopt.binder-cjs.max-alias-steps */
const MAX_ALIAS_STEPS = 100;

/** @hime5 vite-plus-adopt.binder-cjs.alias-step */
const ALIAS_STEP = 1;

/** @hime5 vite-plus-adopt.binder-cjs.dot */
const DOT = ".";

/** @hime5 vite-plus-adopt.binder-cjs.slash */
const SLASH = "/";

/** @hime5 vite-plus-adopt.binder-cjs.start */
const START = 0;

/** @hime5 vite-plus-adopt.binder-cjs.module-assignment-flags */
const MODULE_ASSIGNMENT = combineFlags(SymbolFlags.Module, SymbolFlags.Assignment);

/** @hime5 vite-plus-adopt.binder-cjs.export-property-flags */
const EXPORT_PROPERTY: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.Property, SymbolFlags.ExportValue),
  excludes: EMPTY,
};

/** @hime5 vite-plus-adopt.binder-cjs.export-alias-flags */
const EXPORT_ALIAS: SymbolFlagPair = { includes: SymbolFlags.Alias, excludes: EMPTY };

const stripExtension = (fileName: string): string => {
  const dot = Str.lastIndexOf(DOT)(fileName);
  const slash = Str.lastIndexOf(SLASH)(fileName);
  return Option.match(dot, {
    onNone: () => fileName,
    onSome: (dotIndex) =>
      Option.match(slash, {
        onNone: () => Str.slice(START, dotIndex)(fileName),
        onSome: (slashIndex) => {
          if (dotIndex > slashIndex) {
            return Str.slice(START, dotIndex)(fileName);
          }
          return fileName;
        },
      }),
  });
};

export const createFileSymbol = (binding: FileBinding): void => {
  const symbol = new BoundSymbol(EMPTY, `"${stripExtension(binding.file.fileName)}"`);
  symbol.addDeclaration(binding.file, SymbolFlags.ValueModule);
  binding.attach(symbol);
};

export const lookupSymbolForName: {
  (name: string): (binding: FileBinding) => Option.Option<BoundSymbol>;
  (binding: FileBinding, name: string): Option.Option<BoundSymbol>;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, name: string): Option.Option<BoundSymbol> => {
  const local = Option.fromNullishOr(binding.locals.entries.get(name)).pipe(
    Option.map((found: BoundSymbol) => found.exportSymbol ?? found),
  );
  return local.pipe(
    Option.orElse(() =>
      Option.fromNullishOr(binding.symbol).pipe(Option.flatMap((file) => exportOf(file, name))),
    ),
  );
});

export const lookupIdentifier: {
  (node: Node): (binding: FileBinding) => Option.Option<BoundSymbol>;
  (binding: FileBinding, node: Node): Option.Option<BoundSymbol>;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, node: Node): Option.Option<BoundSymbol> =>
  Option.flatMap(Option.liftPredicate(node, isIdentifier), (identifier) =>
    lookupSymbolForName(binding, escapeLeadingUnderscores(identifier.text)),
  ),
);

export const variableInitializer: {
  (node: Node): (binding: FileBinding) => Option.Option<Node>;
  (binding: FileBinding, node: Node): Option.Option<Node>;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, node: Node): Option.Option<Node> =>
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

export const isExportsOrModuleExportsOrAlias: {
  (node: Node): (binding: FileBinding) => boolean;
  (binding: FileBinding, node: Node): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, node: Node): boolean =>
  searchExportsAlias(binding, [node], EMPTY),
);

export const setCommonJsModuleIndicator: {
  (node: Node): (binding: FileBinding) => boolean;
  (binding: FileBinding, node: Node): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, node: Node): boolean => {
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

export const forEachIdentifierInEntityName: {
  (walk: EntityNameWalk): (binding: FileBinding) => Option.Option<BoundSymbol>;
  (binding: FileBinding, walk: EntityNameWalk): Option.Option<BoundSymbol>;
} = Fn.dual(
  DATA_FIRST_ARITY,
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
  (binding: FileBinding, node: BinaryExpression, scope: Scope): void => {
    const { left } = node;
    if (!setCommonJsModuleIndicator(binding, node) || !isAccessExpression(left)) {
      return;
    }
    const owner = forEachIdentifierInEntityName(binding, {
      node: left.expression,
      containerIsFile: scope.containerIsFile,
      action: markModuleAssignment,
    });
    if (Option.isSome(owner)) {
      declare(binding, { target: exportsOf(owner), node: left, flags: exportsPropertyFlags(node) });
    }
  },
);

export const bindObjectDefinePropertyExport = (
  binding: FileBinding,
  node: CallExpression,
  scope: Scope,
): void => {
  const [target] = node.arguments;
  if (!setCommonJsModuleIndicator(binding, node) || Predicate.isUndefined(target)) {
    return;
  }
  const owner = forEachIdentifierInEntityName(binding, {
    node: target,
    containerIsFile: scope.containerIsFile,
    action: markModuleAssignment,
  });
  if (Option.isSome(owner)) {
    declare(binding, { target: exportsOf(owner), node, flags: EXPORT_PROPERTY });
  }
};
