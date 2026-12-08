import { Option, Predicate } from "effect";
import type { Node } from "tsrs/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isBinaryExpression,
  isBlock,
  isCallExpression,
  isExpressionStatement,
  isForInStatement,
  isFunctionExpression,
  isIdentifier,
  isNumericLiteral,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isReturnStatement,
  isShorthandPropertyAssignment,
  isSourceFile,
  isStringLiteral,
  isStringLiteralLikeNode,
  isVariableDeclaration,
} from "tsrs/ast/is";

import { isFunctionLike } from "./binder-scopes.ts";
import {
  isAccessExpression,
  isStringOrNumericLiteralLike,
  skipParentheses,
} from "./binder-syntax.ts";
import type { AccessExpression } from "./binder-syntax.ts";

/**
 * Answer of an ancestor search at one node: matched, keep climbing, or stop without a match.
 * @internal
 */
export type AncestorVerdict = boolean | "quit";

/**
 * Verdict that ends an ancestor search with no match, as TypeScript's findAncestor allows.
 * @hime5 vite-plus-adopt.typescript-guards.quit-verdict
 */
const QUIT = "quit";

/**
 * Wraps a syntax kind guard so it answers false for a missing node, as TypeScript's own guards
 * accept undefined.
 */
const toleratingAbsence =
  <Narrowed extends Node>(guard: (node: Node) => node is Narrowed) =>
  (node: Node | undefined): node is Narrowed =>
    Predicate.isNotUndefined(node) && guard(node);

/** Tells whether a node is the body block of a function-like declaration. */
const isFunctionBlock = (node: Node | undefined): boolean =>
  Predicate.isNotUndefined(node) && isBlock(node) && isFunctionLike(node.parent);

/**
 * Tells whether a node is a function expression or an arrow function, answering false for a missing
 * node.
 */
const isFunctionExpressionOrArrowFunction = (node: Node | undefined): boolean =>
  Predicate.isNotUndefined(node) && (isFunctionExpression(node) || isArrowFunction(node));

/** Walks up the parents from a node until the judge accepts one or tells the search to stop. */
const ancestorMatching = (
  node: Option.Option<Node>,
  judge: (candidate: Node) => AncestorVerdict,
): Option.Option<Node> => {
  if (Option.isNone(node)) {
    return node;
  }
  const verdict = judge(node.value);
  if (verdict === QUIT) {
    return Option.none();
  }
  if (verdict) {
    return node;
  }
  return ancestorMatching(Option.fromNullishOr(node.value.parent), judge);
};

/**
 * Gives the member named by a property or element access, without the parentheses around an element
 * argument.
 */
const getNameOfAccessExpression = (node: AccessExpression): Node => {
  if (isPropertyAccessExpression(node)) {
    return node.name;
  }
  return skipParentheses(node.argumentExpression);
};

/**
 * Node helpers with the shapes the ported TypeScript binder expects, built over the tsrs syntax
 * guards.
 * @hime5 vite-plus-adopt.typescript-guards.node-functions
 */
export const nodeFunctions = {
  findAncestor: (
    node: Node | undefined,
    judge: (candidate: Node) => AncestorVerdict,
  ): Node | undefined => Option.getOrUndefined(ancestorMatching(Option.fromNullishOr(node), judge)),
  forEachChild: (node: Node, visit: (child: Node) => unknown): unknown => node.forEachChild(visit),
  getNameOfAccessExpression,
  isAccessExpression: toleratingAbsence(isAccessExpression),
  isArrayLiteralExpression: toleratingAbsence(isArrayLiteralExpression),
  isBinaryExpression: toleratingAbsence(isBinaryExpression),
  isBlock: toleratingAbsence(isBlock),
  isCallExpression: toleratingAbsence(isCallExpression),
  isExpressionStatement: toleratingAbsence(isExpressionStatement),
  isForInStatement: toleratingAbsence(isForInStatement),
  isFunctionBlock,
  isFunctionExpression: toleratingAbsence(isFunctionExpression),
  isFunctionExpressionOrArrowFunction,
  isIdentifier: toleratingAbsence(isIdentifier),
  isNumericLiteral: toleratingAbsence(isNumericLiteral),
  isObjectLiteralExpression: toleratingAbsence(isObjectLiteralExpression),
  isPropertyAssignment: toleratingAbsence(isPropertyAssignment),
  isReturnStatement: toleratingAbsence(isReturnStatement),
  isShorthandPropertyAssignment: toleratingAbsence(isShorthandPropertyAssignment),
  isSourceFile: toleratingAbsence(isSourceFile),
  isStringLiteral: toleratingAbsence(isStringLiteral),
  isStringLiteralLike: toleratingAbsence(isStringLiteralLikeNode),
  isStringOrNumericLiteralLike: toleratingAbsence(isStringOrNumericLiteralLike),
  isVariableDeclaration: toleratingAbsence(isVariableDeclaration),
  skipParentheses,
};
