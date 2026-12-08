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

/**
 * Argument count at which the dual CommonJS binding helpers are called with the file binding first
 * instead of curried.
 * @hime5 vite-plus-adopt.binder-cjs.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Walk over the identifiers of an entity name such as `a.b.c`, calling an action on each with its
 * resolved symbol and parent.
 */
export interface EntityNameWalk {
  readonly node: Node;
  readonly containerIsFile: boolean;
  readonly action: (
    name: Node,
    symbol: Option.Option<BoundSymbol>,
    parent: Option.Option<BoundSymbol>,
  ) => Option.Option<BoundSymbol>;
}

/**
 * Limit on alias hops followed when checking whether a variable stands for `exports`, so cyclic
 * aliases end.
 * @hime5 vite-plus-adopt.binder-cjs.max-alias-steps
 */
const MAX_ALIAS_STEPS = 100;

/**
 * Amount the alias search counter grows per hop.
 * @hime5 vite-plus-adopt.binder-cjs.alias-step
 */
const ALIAS_STEP = 1;

/**
 * Matches the file extension stripped from a file name to form its module symbol name.
 * @hime5 vite-plus-adopt.binder-cjs.extension-pattern
 */
const EXTENSION = /\.[^./]*$/u;

/**
 * Flags added to a symbol that receives CommonJS property assignments, making it a module.
 * @hime5 vite-plus-adopt.binder-cjs.module-assignment-flags
 */
const MODULE_ASSIGNMENT = combineFlags(SymbolFlags.Module, SymbolFlags.Assignment);

/**
 * Flags of a value exported by assigning to a property of `exports`.
 * @hime5 vite-plus-adopt.binder-cjs.export-property-flags
 */
const EXPORT_PROPERTY: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.Property, SymbolFlags.ExportValue),
  excludes: EMPTY,
};

/**
 * Flags of an export that re-exports another entity by assigning it to `exports`.
 * @hime5 vite-plus-adopt.binder-cjs.export-alias-flags
 */
const EXPORT_ALIAS: SymbolFlagPair = { includes: SymbolFlags.Alias, excludes: EMPTY };

/** Gives a CommonJS file its module symbol, named by the quoted file path without extension. */
export const createFileSymbol = (binding: FileBinding): void => {
  const symbol = new BoundSymbol(EMPTY, `"${Str.replace(EXTENSION, "")(binding.file.fileName)}"`);
  symbol.addDeclaration(binding.file, SymbolFlags.ValueModule);
  binding.attach(symbol);
};

/**
 * Finds a name among the file's locals, preferring their export symbols, and then among the file
 * module's exports.
 */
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

/** Resolves an identifier node to the file-level symbol with its name. */
export const lookupIdentifier: {
  (node: Node): (binding: FileBinding) => Option.Option<BoundSymbol>;
  (binding: FileBinding, node: Node): Option.Option<BoundSymbol>;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, node: Node): Option.Option<BoundSymbol> =>
  Option.flatMap(Option.liftPredicate(node, isIdentifier), (identifier) =>
    lookupSymbolForName(binding, escapeLeadingUnderscores(identifier.text)),
  ),
);

/** Gives the initializer of the variable an identifier refers to. */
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

/**
 * Expressions a variable may stand for: its initializer and, when that is an assignment, both of
 * its sides.
 */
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

/** Recognizes `exports` or `module.exports` itself. */
const isExportsReference = (node: Node): boolean =>
  isExportsIdentifier(node) || isModuleExportsAccessExpression(node);

/**
 * Searches breadth-first through variable initializers for a reference to `exports`, stopping after
 * a bounded number of hops.
 */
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

/** Tells whether an expression is `exports`, `module.exports`, or a variable that aliases them. */
export const isExportsOrModuleExportsOrAlias: {
  (node: Node): (binding: FileBinding) => boolean;
  (binding: FileBinding, node: Node): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, node: Node): boolean =>
  searchExportsAlias(binding, [node], EMPTY),
);

/**
 * Marks a script as a CommonJS module at its first export assignment and reports whether CommonJS
 * binding applies.
 */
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

/** Node that names the member of an access: the property name or the element argument. */
const accessNameOrArgument = (node: AccessExpression): Node => {
  if (isPropertyAccessExpression(node)) {
    return node.name;
  }
  return node.argumentExpression;
};

/** Resolves the root of an entity name only when it sits in a file-level container. */
const lookupInFileContainer = (
  binding: FileBinding,
  walk: EntityNameWalk,
): Option.Option<BoundSymbol> =>
  Option.liftPredicate(binding, () => walk.containerIsFile).pipe(
    Option.flatMap((bound) => lookupIdentifier(bound, walk.node)),
  );

/** Finds the export of a parent symbol that an access expression names. */
export const memberOfAccess =
  (parent: Option.Option<BoundSymbol>) =>
  (node: AccessExpression): Option.Option<BoundSymbol> =>
    getElementOrPropertyAccessName(node).pipe(
      Option.flatMap((key) => parent.pipe(Option.flatMap((symbol) => exportOf(symbol, key)))),
    );

/**
 * Resolves an entity name from its root outward, calling the walk's action on each part and
 * returning the last symbol.
 */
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

/** Marks a symbol as a module that receives property assignments. */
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

/**
 * Chooses alias flags when an aliasable value is assigned directly onto exports, and value property
 * flags otherwise.
 */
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

/**
 * Binds `exports.x = ...` or `module.exports.x = ...` as an export of the module it is assigned on.
 */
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

/** Binds `Object.defineProperty(exports, ...)` as an exported property of its target module. */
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
