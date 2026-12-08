import { Array as Arr, Option } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type { Node } from "tsrs/ast";
import {
  isArrowFunction,
  isBinaryExpression,
  isCallExpression,
  isClassExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isVariableDeclaration,
} from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { isPrototypeAccess } from "./binder-assignment.ts";
import { isFunctionLike } from "./binder-scopes.ts";
import type { BoundSymbol } from "./binder-symbols.ts";
import {
  getRightMostAssignedExpression,
  isAssignmentExpression,
  skipParentheses,
} from "./binder-syntax.ts";
import { combineFlags, hasFlag } from "./flags.ts";

/**
 * Symbol kinds that can always carry properties assigned after their declaration.
 * @hime5 vite-plus-adopt.binder-expando-symbol.expando-flags
 */
const EXPANDO_FLAGS = combineFlags(
  SymbolFlags.Function,
  SymbolFlags.Class,
  SymbolFlags.NamespaceModule,
);

/** Tells whether a node is a function expression or an arrow function. */
const isFunctionOrArrow = (node: Node): boolean =>
  isFunctionExpression(node) || isArrowFunction(node);

/**
 * Returns the initializer when it is a value TypeScript lets later assignments add properties to,
 * as its binder does.
 */
const expandoInitializer = (
  initializer: Node,
  isPrototypeAssignment: boolean,
): Option.Option<Node> => {
  if (isCallExpression(initializer)) {
    return Option.liftPredicate(initializer, () =>
      isFunctionOrArrow(skipParentheses(initializer.expression)),
    );
  }
  if (isFunctionOrArrow(initializer) || isClassExpression(initializer)) {
    return Option.some(initializer);
  }
  return Option.liftPredicate(
    initializer,
    (candidate) =>
      isObjectLiteralExpression(candidate) &&
      (!Arr.isReadonlyArrayNonEmpty(candidate.properties) || isPrototypeAssignment),
  );
};

/** Finds the expando value on the right of the assignment that a node is the target of. */
const assignedExpandoInitializer = (node: Node): Option.Option<Node> =>
  Option.flatMap(Option.liftPredicate(node.parent, isAssignmentExpression), (assignment) =>
    expandoInitializer(assignment.right, isPrototypeAccess(assignment.left)),
  );

/** Right side of the binary expression whose left is the given property access. */
const assignedRight = (node: Node): Option.Option<Node> =>
  Option.liftPredicate(node.parent, isBinaryExpression).pipe(
    Option.filter(() => isPropertyAccessExpression(node)),
    Option.map((assignment) => assignment.right),
  );

/** Value a declaration, assignment or property access is given, if any. */
const initializerOf = (node: Node): Option.Option<Node> => {
  if (isVariableDeclaration(node)) {
    return Option.fromNullishOr(node.initializer);
  }
  if (isBinaryExpression(node)) {
    return Option.some(node.right);
  }
  return assignedRight(node);
};

/** Node to check for a prototype access when judging whether a declaration is an expando. */
const prototypeTargetOf = (node: Node): Node => {
  if (isVariableDeclaration(node)) {
    return node.name;
  }
  if (isBinaryExpression(node)) {
    return node.left;
  }
  return node;
};

/** Tells whether an operator is `||` or `??`, which pick a default value. */
const isDefaultingOperator = (kind: SyntaxKind): boolean =>
  kind === SyntaxKind.BarBarToken || kind === SyntaxKind.QuestionQuestionToken;

/** Takes the default side of an `a || b` or `a ?? b` initializer, where the expando value sits. */
const defaultedValue = (node: Node): Node => {
  if (isBinaryExpression(node) && isDefaultingOperator(node.operatorToken.kind)) {
    return node.right;
  }
  return node;
};

/**
 * Tells whether a declaration's value lets members be added to it later, mirroring the TypeScript
 * binder.
 */
const declarationIsExpando = (node: Node): boolean => {
  if (isCallExpression(node)) {
    return Option.isSome(assignedExpandoInitializer(node));
  }
  const isPrototype = isPrototypeAccess(prototypeTargetOf(node));
  return initializerOf(node).pipe(
    Option.map((initializer) => defaultedValue(getRightMostAssignedExpression(initializer))),
    Option.flatMap((value) => expandoInitializer(value, isPrototype)),
    Option.isSome,
  );
};

/**
 * Tells whether a bound symbol can receive properties through later assignments, by its flags or
 * its declared value.
 */
export const isExpandoSymbol = (symbol: BoundSymbol): boolean =>
  hasFlag(symbol.flags, EXPANDO_FLAGS) ||
  Option.exists(Option.fromNullishOr(symbol.valueDeclaration), declarationIsExpando);

/** Tells whether a symbol is declared as a function or as a variable that holds one. */
export const isFunctionSymbol = (symbol: Option.Option<BoundSymbol>): boolean =>
  symbol.pipe(
    Option.flatMap((found) => Option.fromNullishOr(found.valueDeclaration)),
    Option.exists(
      (declaration) =>
        isFunctionDeclaration(declaration) ||
        (isVariableDeclaration(declaration) && isFunctionLike(declaration.initializer)),
    ),
  );

/** Tells whether a declaration is assigned a function or arrow that can carry expando members. */
export const hasFunctionLikeExpandoInitializer = (declaration: Node): boolean =>
  Option.exists(assignedExpandoInitializer(declaration), isFunctionOrArrow);
